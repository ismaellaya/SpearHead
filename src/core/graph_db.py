from neo4j import GraphDatabase
from typing import Optional
import json
import re

from .logger import get_logger
from .exceptions import GraphDBConnectionError, GraphDBQueryError

log = get_logger("graph_db")

# Allowlists to prevent Cypher injection via labels, relationship types, and property keys
ALLOWED_LABELS = frozenset({
    "Person", "Company", "Education", "Website", "Location",
    "Topic", "Username", "Email", "Entity", "Certification",
    "Organization", "Technology", "Event", "Project", "Skill",
})

ALLOWED_RELATIONSHIP_TYPES = frozenset({
    "RELATED_TO", "WORKS_AT", "INTERESTED_IN", "REGISTERED_ON",
    "EDUCATED_AT", "LIVES_IN", "HAS_USERNAME", "HAS_EMAIL",
    "STUDIES_AT", "MEMBER_OF", "KNOWS",
    "USES", "PARTICIPATED_IN", "CREATED", "FOUNDED",
    "WORKED_AT", "ASSOCIATED_WITH", "LINKED_TO", "CERTIFIED_IN",
    # Account modelling: Person-[HAS_USERNAME]->Username-[ON_PLATFORM]->Website
    "ON_PLATFORM",
    # Domain infrastructure (WHOIS / DNS / Certificate Transparency)
    "HOSTED_BY", "REGISTERED_BY", "USES_SERVICE", "ISSUED_BY",
})

# Valid Neo4j identifier pattern: alphanumeric + underscores only
_SAFE_IDENTIFIER_RE = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*$")


def _validate_label(label: str) -> str:
    """Validate and return a safe node label, or fall back to 'Entity'."""
    label = label.strip().capitalize() if label else "Entity"
    if label in ALLOWED_LABELS:
        return label
    # Accept if it matches safe identifier pattern (no special chars)
    if _SAFE_IDENTIFIER_RE.match(label):
        return label
    log.warning("Label '%s' not in allowlist and contains unsafe chars. Falling back to 'Entity'.", label)
    return "Entity"


def _validate_rel_type(rel_type: str) -> str:
    """Validate and return a safe relationship type, or fall back to 'RELATED_TO'."""
    rel_type = rel_type.strip().upper().replace(" ", "_") if rel_type else "RELATED_TO"
    if rel_type in ALLOWED_RELATIONSHIP_TYPES:
        return rel_type
    # Accept if it matches safe identifier pattern (no special chars)
    if _SAFE_IDENTIFIER_RE.match(rel_type):
        return rel_type
    log.warning("Relationship type '%s' not in allowlist and contains unsafe chars. Falling back to 'RELATED_TO'.", rel_type)
    return "RELATED_TO"


def _validate_property_key(key: str) -> bool:
    """Check that a property key is a safe identifier."""
    return bool(_SAFE_IDENTIFIER_RE.match(key))


def source_context_for(props: dict, owner_name: str = "") -> str:
    """Where an entity was found, from its node properties.

    The Profiler stores provenance in `sources` — a JSON string keyed by the
    owner (target) name, since one entity can be linked from several targets.
    Prefers the entry for `owner_name`, then any entry; a plain
    `source_context` property (manual edits) wins if present.
    """
    explicit = props.get("source_context")
    if isinstance(explicit, str) and explicit.strip():
        return explicit.strip()
    try:
        sources = json.loads(props.get("sources") or "{}")
    except (TypeError, ValueError):
        return ""
    if not isinstance(sources, dict) or not sources:
        return ""
    value = sources.get(owner_name) or next(iter(sources.values()), "")
    return value.strip() if isinstance(value, str) else ""


class GraphDB:
    """Simple Neo4j connector skeleton for research and safe testing.


    """

    def __init__(self, uri: str, user: str, password: str):
        try:
            self._driver = GraphDatabase.driver(uri, auth=(user, password))
            # Test connection
            self._driver.verify_connectivity()
        except Exception as e:
            log.warning("Failed to connect to Neo4j at %s: %s", uri, e)
            self._driver = None
            raise GraphDBConnectionError(f"Failed to connect to Neo4j at {uri}") from e

    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc_val, exc_tb):
        self.close()

    def close(self):
        if self._driver:
            self._driver.close()

    def run_query(self, query: str, parameters: Optional[dict] = None):
        """Execute a query and return all records as a list.
        This consumes the result immediately before the session closes."""
        try:
            with self._driver.session() as session:
                result = session.run(query, parameters or {})
                # Consume all records immediately while the session is open
                return list(result)
        except Exception as e:
            log.error("Query execution failed: %s", e)
            raise GraphDBQueryError(f"Query execution failed: {e}") from e

    # Example safe helper: create a labelled node (for research only)
    def create_node(self, label: str, properties: dict):
        label = _validate_label(label)
        # Use MERGE if name is present to avoid duplicates
        if "name" in properties:
            query = f"MERGE (n:{label} {{name: $name}}) SET n += $props RETURN elementId(n) as id"
            params = {"props": properties, "name": properties["name"]}
            log.info("Merging Node (%s): %s", label, properties.get('name'))
        else:
            query = f"CREATE (n:{label} $props) RETURN elementId(n) as id"
            params = {"props": properties}
            log.info("Creating Node (%s): %s", label, properties)

        with self._driver.session() as session:
            result = session.run(query, **params)
            record = result.single()
            if record:
                # print(f"   [DB] Node Created ID: {record['id']}")
                return record["id"]
            return None

    def create_relationship(self, id1: str, id2: str, rel_type: str):
        rel_type = _validate_rel_type(rel_type)
        query = f"MATCH (a), (b) WHERE elementId(a) = $id1 AND elementId(b) = $id2 MERGE (a)-[r:{rel_type}]->(b) RETURN r"
        # Debug Log
        log.info("Creating Rel (%s): %s -> %s", rel_type, id1, id2)
        with self._driver.session() as session:
            session.run(query, id1=id1, id2=id2)

    def clear_database(self):
        """DANGER: Deletes all nodes and relationships."""
        log.warning("!!! CLEARING DATABASE !!!")
        query = "MATCH (n) DETACH DELETE n"
        with self._driver.session() as session:
            session.run(query)

    def find_person(self, target: str):
        """Finds a Person node by name or email (case-insensitive exact match)."""
        query = """
        MATCH (p:Person)
        WHERE toLower(p.name) = toLower($target)
           OR toLower(p.email) = toLower($target)
        RETURN p.name as name, p.email as email, p.vulnerabilities as vulnerabilities, elementId(p) as id
        LIMIT 1
        """
        try:
            with self._driver.session() as session:
                result = session.run(query, target=target)
                record = result.single()
                if record:
                    return {
                        "name": record["name"],
                        "email": record["email"],
                        "vulnerabilities": record["vulnerabilities"],
                        "id": record["id"]
                    }
                return None
        except Exception as e:
            log.error("Error searching for person: %s", e)
            return None

    def find_node(self, target: str):
        """Finds ANY node by name, email, or url (case-insensitive exact match)."""
        query = """
        MATCH (n)
        WHERE toLower(n.name) = toLower($target)
           OR toLower(n.email) = toLower($target)
           OR toLower(n.url) = toLower($target)
        RETURN labels(n) as labels, properties(n) as props, elementId(n) as id
        LIMIT 1
        """
        try:
            with self._driver.session() as session:
                result = session.run(query, target=target)
                record = result.single()
                if record:
                    props = dict(record["props"])
                    return {
                        "name": props.get("name", "Unknown"),
                        "labels": record["labels"],
                        "properties": props,
                        "id": record["id"]
                    }
                return None
        except Exception as e:
            log.error("Error searching for node: %s", e)
            return None

    def get_node_relationships(self, node_id: str):
        """Retrieves all relationships for a given node ID."""
        query = """
        MATCH (n)-[r]-(m)
        WHERE elementId(n) = $id
        RETURN type(r) as rel_type, labels(m) as target_labels, m.name as target_name, startNode(r) = n as is_outgoing
        LIMIT 20
        """
        try:
            with self._driver.session() as session:
                result = session.run(query, id=node_id)
                relationships = []
                for record in result:
                    direction = "->" if record["is_outgoing"] else "<-"
                    target_label = record["target_labels"][0] if record["target_labels"] else "Unknown"
                    relationships.append(f"{direction} {record['rel_type']} {direction} {record['target_name']} ({target_label})")
                return relationships
        except Exception as e:
            log.error("Error getting relationships: %s", e)
            return []

    def update_node(self, node_id: str, properties: dict):
        """Updates a node's properties."""
        # Filter out 'id' if present to avoid overwriting
        props = {k: v for k, v in properties.items() if k != 'id'}

        if not props:
            return False

        # Filter out property keys with unsafe characters to prevent Cypher injection
        unsafe_keys = [k for k in props if not _validate_property_key(k)]
        if unsafe_keys:
            log.warning("Rejecting unsafe property keys: %s", unsafe_keys)
            props = {k: v for k, v in props.items() if _validate_property_key(k)}
            if not props:
                return False

        set_parts = [f"n.{k} = ${k}" for k in props.keys()]
        set_clause = ", ".join(set_parts)
        
        query = f"MATCH (n) WHERE elementId(n) = $id SET {set_clause}"
        
        try:
            with self._driver.session() as session:
                session.run(query, id=node_id, **props)
            log.info("Updated node %s with %s", node_id, props)
            return True
        except Exception as e:
            log.error("Error updating node: %s", e)
            return False

    def add_source_to_node(self, node_id: str, source_from_node: str, source_value: str, confidence: str = "Medium"):
        """Adds a source and confidence to a node, indexed by the source node name.
        Stores as JSON strings since Neo4j doesn't support nested objects as properties.
        
        Args:
            node_id: The target node ID
            source_from_node: The name of the node where this source comes from (e.g., "Ismael Laya")
            source_value: The actual source information (e.g., "Works at Company XYZ")
            confidence: The confidence level for this source
        """
        if not source_from_node or not source_value:
            return False
        
        source_from_node = source_from_node.strip()
        source_value = source_value.strip()
        
        try:
            with self._driver.session() as session:
                # Get current sources and confidence from the node
                get_query = "MATCH (n) WHERE elementId(n) = $id RETURN n.sources as sources, n.confidence as confidence"
                result = session.run(get_query, id=node_id)
                record = result.single()
                
                if record:
                    # Parse JSON strings to dictionaries (or initialize empty dicts)
                    sources_json = record["sources"]
                    confidence_json = record["confidence"]
                    
                    sources_dict = json.loads(sources_json) if sources_json and isinstance(sources_json, str) else {}
                    confidence_dict = json.loads(confidence_json) if confidence_json and isinstance(confidence_json, str) else {}
                    
                    # Update with new source and confidence, indexed by source node name
                    sources_dict[source_from_node] = source_value
                    confidence_dict[source_from_node] = confidence
                    
                    # Convert back to JSON strings for storage
                    sources_json_str = json.dumps(sources_dict, ensure_ascii=False)
                    confidence_json_str = json.dumps(confidence_dict, ensure_ascii=False)
                    
                    # Update the node with the new JSON strings
                    update_query = "MATCH (n) WHERE elementId(n) = $id SET n.sources = $sources, n.confidence = $confidence"
                    session.run(update_query, id=node_id, sources=sources_json_str, confidence=confidence_json_str)
                    log.info("Added source to node %s from '%s': %s", node_id, source_from_node, source_value)
                    return True
                else:
                    log.warning("Node %s not found", node_id)
                    return False
        except Exception as e:
            log.error("Error adding source to node: %s", e)
            return False
