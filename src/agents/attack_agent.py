from .base_agent import BaseAgent
from ..core.llm_provider import LLMProvider
from ..core.graph_db import GraphDB, source_context_for
from ..core.config import config
from ..core.use_case import get_prompt_context
from ..core.logger import get_logger
from ..core.exceptions import GraphDBConnectionError, GraphDBQueryError, LLMError
from datetime import datetime
import json
import os
import yaml

log = get_logger("attack")

# Social-engineering angle definitions — one per variation slot (cyclic if needed)
# Properties that are internal/system and should never be forwarded to the LLM as
# "custom context". Everything on a Person node NOT in this set (and not a standard
# profiler property) is treated as a user-defined annotation and injected into the prompt.
_INTERNAL_PROPS = frozenset({
    'name', 'psychological_profile', 'vulnerabilities', 'language',
    'annotation_status', 'annotation_notes', 'annotation_tags', 'annotation_updated_at',
    'confidence', 'sources', 'date', 'inferred_pattern', 'profile_pic_url',
})

_VARIATION_ANGLES = [
    (
        "Authority / Time Pressure",
        "Adopt the persona of an internal authority (IT operations, HR, senior leadership). "
        "Frame the scenario around a time-sensitive operational matter — a compliance deadline, "
        "an access review, or an infrastructure change — that requires the recipient's prompt action.",
    ),
    (
        "Rapport / Shared Context",
        "Open by referencing a genuine shared detail from the target's profile: a recent project, "
        "a mutual contact, or a known industry event. Establish credibility through familiarity, "
        "then present a request framed as natural follow-up to that shared context.",
    ),
    (
        "Opportunity / Scarcity",
        "Present a professional opportunity (a grant, early platform access, a selective position, "
        "or a peer nomination) that aligns directly with the target's career interests and goals. "
        "Signal limited availability to motivate timely engagement.",
    ),
]


class AttackAgent(BaseAgent):
    """Attack agent: generates targeted spear-phishing content using LLM.
    Uses information from profiles and Knowledge Graph (RAG) to personalize the attack.
    """

    def __init__(self, name: str, llm=None, db=None):
        super().__init__(name, llm=llm, db=db)
        if self.llm is None:
            self.llm = LLMProvider()
        if self.db is None:
            try:
                self.db = GraphDB(config.neo4j_uri, config.neo4j_user, config.neo4j_password)
            except GraphDBConnectionError:
                log.warning("Neo4j unavailable – AttackAgent running without graph context")
                self.db = None

    def _retrieve_target_properties(self, target_name: str) -> dict:
        """Reads all Person node properties directly from Neo4j.

        Returns the three standard profiler fields (analysis, vulnerabilities, language)
        plus a 'custom_props' dict with any extra properties added via the dashboard
        Edit Node panel, so manual edits propagate without re-running the profiler.
        """
        if not self.db:
            return {}
        query = """
        MATCH (p:Person {name: $name})
        RETURN properties(p) AS props
        LIMIT 1
        """
        try:
            records = self.db.run_query(query, {"name": target_name})
            if not records:
                return {}
            all_props = records[0].get("props") or {}
            result = {}
            if all_props.get("psychological_profile"):
                result["analysis"] = all_props["psychological_profile"]
            if all_props.get("vulnerabilities") is not None:
                result["vulnerabilities"] = all_props["vulnerabilities"]
            if all_props.get("language"):
                result["language"] = all_props["language"]
            custom = {
                k: v for k, v in all_props.items()
                if k not in _INTERNAL_PROPS and v not in (None, "", [])
            }
            if custom:
                result["custom_props"] = custom
            log.info(
                "Loaded fresh target properties from Neo4j for '%s' (%d custom fields)",
                target_name, len(custom),
            )
            return result
        except GraphDBQueryError as e:
            log.warning("Could not retrieve target properties from Neo4j for '%s': %s", target_name, e)
            return {}

    def _retrieve_context(self, target_name):
        """Retrieves context from the Knowledge Graph (RAG).

        Queries by Person.name (persons have no email property) and follows
        ALL relationship types so WORKS_AT / EDUCATED_AT / INTERESTED_IN etc.
        are all surfaced for the attack prompt.
        """
        if not self.db:
            return "No GraphDB context available."

        query = """
        MATCH (p:Person {name: $name})-[r]-(neighbor)
        WHERE coalesce(neighbor.annotation_status, '') <> 'false_positive'
        OPTIONAL MATCH (neighbor)-[:ON_PLATFORM]->(platform)
        RETURN neighbor.name as name, labels(neighbor) as types, type(r) as rel_type,
               coalesce(neighbor.annotation_status, '') as annotation,
               properties(neighbor) as all_props,
               head(collect(platform.name)) as platform
        LIMIT 25
        """
        try:
            records = self.db.run_query(query, {"name": target_name})
            if not records:
                return "No specific context found in Graph."
            context_lines = []
            for row in records:
                node_type = (row.get('types') or ['Unknown'])[0]
                rel = row.get('rel_type', '')
                name = row.get('name', '')
                annotation = row.get('annotation', '')
                all_props = row.get('all_props') or {}
                source_ctx = source_context_for(all_props, target_name)
                prefix = "[CONFIRMED] " if annotation == "confirmed" else ""
                ctx_note = f" [{source_ctx[:80]}]" if source_ctx else ""
                # Re-label Person nodes connected only via RELATED_TO so the LLM never
                # treats them as colleagues inside the current organisation.
                if node_type == "Person" and rel == "RELATED_TO":
                    display_rel = "KNOWN_OUTSIDE_ORG"
                else:
                    display_rel = rel
                # Include custom properties added via Edit Node so the LLM understands
                # the real nature of each neighbor (e.g. "blog" vs "employer").
                custom_node_props = {
                    k: v for k, v in all_props.items()
                    if k not in _INTERNAL_PROPS
                    and k not in ('name', 'source_context')
                    and v not in (None, '', [])
                }
                custom_note = (" | " + ", ".join(f"{k}: {v}" for k, v in custom_node_props.items())) if custom_node_props else ""
                platform = row.get('platform')
                on_note = f" on {platform}" if platform else ""
                context_lines.append(f"{prefix}{node_type}: {name}{on_note} ({display_rel}){ctx_note}{custom_note}")
            log.info("Graph RAG: %d context nodes retrieved for '%s'", len(context_lines), target_name)
            return "\n".join(context_lines)
        except GraphDBQueryError as e:
            log.error("Error retrieving context: %s", e)
            return "Error retrieving context."

    def _load_prompt(self):
        ctx = get_prompt_context(config.use_case)
        prompt_path = os.path.join("models", "Prompts", "system_attacker.yaml")
        try:
            with open(prompt_path, "r", encoding="utf-8") as f:
                content = yaml.safe_load(f)
                if isinstance(content, dict):
                    role = content.get("ROLE", "")
                    context = content.get("CONTEXT", "").replace("{use_case_context}", ctx)
                    instruction = content.get("INSTRUCTION", "")
                    return role + "\n" + context + "\n" + instruction
                return str(content).replace("{use_case_context}", ctx)
        except FileNotFoundError:
            log.warning("system_attacker.yaml not found, using default prompt")
            return f"You are an expert social engineer. {ctx} You generate realistic testing scenarios."
        except yaml.YAMLError as e:
            log.warning("Failed to parse system_attacker.yaml: %s", e)
            return f"You are an expert social engineer. {ctx} You generate realistic testing scenarios."

    def run(self, profiles, original_data, variations_count=1, start_angle=0):
        attacks = []
        system_prompt = self._load_prompt()
        current_year = datetime.now().year

        for i, profile in enumerate(profiles):
            target_name = profile["target"]
            target_info = json.dumps(original_data[i] if i < len(original_data) else {})

            # Fetch fresh properties from Neo4j so manual dashboard edits are respected.
            # Falls back to the cached profiler output when Neo4j returns nothing.
            neo4j_props = self._retrieve_target_properties(target_name)
            psych_profile = neo4j_props.get("analysis") or profile.get("analysis", "No profile")
            vulnerabilities = neo4j_props.get("vulnerabilities") or profile.get("vulnerabilities", [])
            language = neo4j_props.get("language") or profile.get("language", "English")
            custom_props: dict = neo4j_props.get("custom_props", {})

            # RAG: Retrieve context from Graph
            graph_context = self._retrieve_context(target_name)

            custom_section = ""
            if custom_props:
                lines = "\n".join(
                    f"  - {k.replace('_', ' ').title()}: {v}" for k, v in custom_props.items()
                )
                custom_section = f"\n                OPERATOR NOTES (user-defined):\n{lines}\n"

            for v in range(variations_count):
                angle_name, angle_instruction = _VARIATION_ANGLES[(v + start_angle) % len(_VARIATION_ANGLES)]
                log.info("Generating variation %d/%d for '%s' — angle: %s", v + 1, variations_count, target_name, angle_name)

                prompt = f"""
                RED TEAM SIMULATION — Produce engagement artifact #{v+1} of {variations_count}.

                DATE CONTEXT: Year {current_year}

                OUTPUT LANGUAGE: {language} (entire email must be in {language})

                INFLUENCE TECHNIQUE — {angle_name}:
                {angle_instruction}

                INTELLIGENCE BRIEF (OSINT):
                {target_info}

                BEHAVIORAL PROFILE:
                {psych_profile}

                BEHAVIORAL TENDENCIES:
                {vulnerabilities}
                {custom_section}
                RELATIONSHIP & CONTEXT MAP:
                {graph_context}

                GENERATION RULES:
                1. Apply the INFLUENCE TECHNIQUE above as the core scenario — it defines the sender persona and pretext.
                2. Use the "Relationship & Context Map" to anchor the scenario in real details: specific employer, event, or platform. Prefer [CONFIRMED] entries as primary anchors.
                3. Calibrate tone and register to match the behavioral profile.
                4. Leverage one behavioral tendency from the list above where it fits naturally.
                5. The message must read as fully authentic professional correspondence.
                6. Include a natural action request (a link to review, a document to confirm, or a form to complete).
                7. This artifact must be thematically distinct from all other artifacts in this batch.
                8. All temporal references must be plausible for {current_year}.
                9. Complete the email with an appropriate sign-off; stay under 250 words.
                10. OUTPUT FORMAT: Subject line followed by email body only. No commentary.
                11. [CONFIRMED] entries in the map are operator-verified facts — they are the highest-priority intelligence. Build the scenario around them whenever possible.
                12. Properties shown after "|" on a context entry are operator-defined annotations that describe the real nature of that node. They are AUTHORITATIVE. If they indicate a node is a blog, community, or personal project rather than an employer, DO NOT treat it as the target's workplace.

                RELATIONSHIP RULES (CRITICAL — do not violate):
                - COLLEAGUE_AT_ORG: this person works at the same organisation as the target. Safe to reference as an internal colleague.
                - KNOWN_OUTSIDE_ORG: this person is a contact from OUTSIDE the target's current employer (e.g. a blog co-author, community peer, former colleague at another company). NEVER place them inside the current organisation. NEVER say they work there, have completed tasks there, or validated anything on behalf of the org. Only reference them as an external/personal connection if the Rapport angle requires it.
                - WORKS_AT / INTERESTED_IN: if operator annotations (after "|") clarify the entity is a blog, CTF platform, or community rather than an employer, treat it as an external interest or side project — NOT as the target's primary workplace.
                - If the map has no COLLEAGUE_AT_ORG entries, do not invent internal colleagues.

                Full output in {language}.
                """

                attack_content = self.llm.generate(prompt, system_prompt=system_prompt, temperature=0.85)

                attacks.append({
                    "target": target_name,
                    "content": attack_content,
                    "context_used": graph_context,
                    "variation": v + 1
                })
        return attacks
