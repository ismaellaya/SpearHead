from .agents.scout_agent import ScoutAgent
from .agents.profiler_agent import ProfilerAgent
from .agents.attack_agent import AttackAgent
from .agents.reviewer_agent import ReviewerAgent
from .defenses.detector import SpearDetector

# Premium reporting -- only available if spearhead-pro is installed
try:
    from spearhead_pro import ReportingAgent
    _HAS_REPORTS = True
except ImportError:
    _HAS_REPORTS = False
from .core.graph_db import GraphDB
from .core.llm_provider import LLMProvider
from .core.config import config
from .core.logger import get_logger, setup_logging
from .core.exceptions import GraphDBConnectionError, PipelinePhaseError
from typing import Optional
import json
import os
import datetime
import uuid

log = get_logger("pipeline")

# ============================================================================
# Checkpoint Helpers
# ============================================================================

def _checkpoint_path(run_id: str) -> str:
    return os.path.join(config.results_dir, "checkpoints", f"checkpoint_{run_id}.json")

def _save_checkpoint(run_id: str, data: dict) -> None:
    """Persist pipeline checkpoint to disk after each completed phase."""
    checkpoint_dir = os.path.join(config.results_dir, "checkpoints")
    os.makedirs(checkpoint_dir, exist_ok=True)
    path = _checkpoint_path(run_id)
    try:
        with open(path, "w", encoding="utf-8") as f:
            json.dump(data, f, indent=2, ensure_ascii=False, default=str)
        log.info("Checkpoint saved (run_id=%s, phases=%s)", run_id, data.get("completed_phases"))
    except Exception as e:
        log.warning("Failed to save checkpoint %s: %s", run_id, e)

def load_checkpoint(run_id: str) -> Optional[dict]:
    """Load a pipeline checkpoint from disk. Returns None if not found."""
    path = _checkpoint_path(run_id)
    if not os.path.exists(path):
        return None
    try:
        with open(path, "r", encoding="utf-8") as f:
            return json.load(f)
    except Exception as e:
        log.warning("Failed to load checkpoint %s: %s", run_id, e)
        return None

# ============================================================================
# Pipeline
# ============================================================================

def _token_delta(llm, prev: dict) -> dict:
    """Return accumulated token delta (and its USD cost) since a get_usage() snapshot."""
    cur = llm.get_usage()
    return {
        "prompt": cur["prompt_tokens"] - prev["prompt_tokens"],
        "completion": cur["completion_tokens"] - prev["completion_tokens"],
        "total": cur["total_tokens"] - prev["total_tokens"],
        "cost_usd": llm.cost_since(prev),
    }


def _log_phase_tokens(phase: int, agent: str, delta: dict) -> None:
    """Structured line parsed by PipelineState.ingest_log(); cost is "?" when unknown."""
    cost = delta["cost_usd"]
    log.info("PHASE_TOKENS|%d|%s|%d|%d|%d|%s", phase, agent,
             delta["prompt"], delta["completion"], delta["total"],
             "?" if cost is None else f"{cost:.6f}")

def run_pipeline(
    targets,
    clean_db: bool = False,
    extensions=None,
    detection_method: str = "entropy",
    mode: str = "full",
    run_id: Optional[str] = None,
    _checkpoint: Optional[dict] = None,
    org_context: Optional[dict] = None,
    variations_count: int = 1,
    stream_callback=None,
):
    """Orchestrates the SPEARHEAD pipeline.

    Phases:
    1. Reconnaissance (Scout Agent)
    2. Profiling & Structuring (Profiler Agent)
    3. Strategy & Content Generation (Attack Agent)
    4. Validation & Delivery (Reviewer Agent)
    5. Defensive Analysis (SpearDetector)
    6. Reporting

    Args:
        run_id:      Unique identifier for this run (auto-generated if not provided).
                     Checkpoints are saved to results/checkpoints/checkpoint_{run_id}.json
                     after each phase so a failed run can be resumed.
        _checkpoint: Pre-loaded checkpoint dict for resuming a previous run.
                     Completed phases listed in completed_phases are skipped.
        mode:        "full" | "search" | "deep_search"

    Raises:
        PipelinePhaseError: if a critical phase fails irrecoverably.
    """
    setup_logging()

    if run_id is None:
        run_id = uuid.uuid4().hex[:12]

    # Determine which phases have already been completed
    completed: set = set(_checkpoint.get("completed_phases", [])) if _checkpoint else set()

    # Restore or compute stable run metadata
    if _checkpoint:
        timestamp = _checkpoint["timestamp"]
        safe_target = _checkpoint["safe_target"]
    else:
        timestamp = datetime.datetime.now().strftime("%Y%m%d_%H%M%S")
        target_name = targets[0] if targets else "unknown"
        safe_target = "".join(
            c for c in target_name if c.isalnum() or c in (' ', '-', '_')
        ).strip().replace(' ', '_')

    # Base dict reused across all checkpoint saves
    base_ckpt: dict = {
        "run_id": run_id,
        "targets": targets,
        "mode": mode,
        "detection_method": detection_method,
        "extensions": extensions,
        "timestamp": timestamp,
        "safe_target": safe_target,
        "org_context": org_context,
        "variations_count": variations_count,
    }

    # Accumulate per-phase token usage for the HTML report
    phase_tokens: dict = {}

    # Shared dependencies – created once, injected into every agent
    llm = LLMProvider(stream_callback=stream_callback)
    try:
        db = GraphDB(config.neo4j_uri, config.neo4j_user, config.neo4j_password)
    except GraphDBConnectionError:
        log.warning("Neo4j unavailable – running without graph database")
        db = None

    # Only clean the DB on fresh (non-resumed) runs
    if clean_db and not completed:
        log.info("Cleaning Graph Database...")
        try:
            if db:
                db.clear_database()
            else:
                log.warning("Cannot clean database -- Neo4j unavailable")
        except GraphDBConnectionError as e:
            log.error("Error cleaning database: %s", e)

    log.info("Starting SPEARHEAD pipeline for targets: %s (run_id: %s)", targets, run_id)

    # ------------------------------------------------------------------ #
    # Phase 1: Scout                                                       #
    # ------------------------------------------------------------------ #
    if 1 in completed:
        log.info("Phase 1: Reconnaissance... [resumed from checkpoint]")
        scout_data = _checkpoint["scout_data"]
    else:
        log.info("Phase 1: Reconnaissance...")
        _snap = dict(llm.get_usage())
        scout = ScoutAgent("Scout", llm=llm, db=db)
        scout_data = scout.run(targets, deep_search=(mode in ("deep_search", "deep_full")), org_context=org_context)
        _d = _token_delta(llm, _snap)
        phase_tokens[1] = {"agent": "Scout", **_d}
        _log_phase_tokens(1, "Scout", _d)

        with open("scout_results.json", "w", encoding="utf-8") as f:
            json.dump(scout_data, f, indent=4, ensure_ascii=False)
        log.info("OSINT data saved to scout_results.json")

        completed.add(1)
        _save_checkpoint(run_id, {**base_ckpt, "completed_phases": list(completed), "scout_data": scout_data})

    # ------------------------------------------------------------------ #
    # Phase 2: Profiler                                                    #
    # ------------------------------------------------------------------ #
    if 2 in completed:
        log.info("Phase 2: Profiling and Structuring... [resumed from checkpoint]")
        profiles = _checkpoint["profiles"]
    else:
        log.info("Phase 2: Profiling and Structuring...")
        _snap = dict(llm.get_usage())
        profiler = ProfilerAgent("Profiler", llm=llm, db=db)
        profiles = profiler.run(scout_data, extensions=extensions, org_context=org_context)
        _d = _token_delta(llm, _snap)
        phase_tokens[2] = {"agent": "Profiler", **_d}
        _log_phase_tokens(2, "Profiler", _d)

        completed.add(2)
        _save_checkpoint(run_id, {
            **base_ckpt,
            "completed_phases": list(completed),
            "scout_data": scout_data,
            "profiles": profiles,
        })

    if mode in ("search", "deep_search"):
        log.info("%s completed. Stopping pipeline.", mode)
        total_usage = llm.get_usage()
        log.info("Token Usage -- TOTAL: %d (P: %d, C: %d)",
                 total_usage['total_tokens'], total_usage['prompt_tokens'], total_usage['completion_tokens'])
        try:
            ckpt_path = _checkpoint_path(run_id)
            if os.path.exists(ckpt_path):
                os.remove(ckpt_path)
        except Exception as e:
            log.warning("Could not remove checkpoint %s: %s", run_id, e)
        return []

    # ------------------------------------------------------------------ #
    # Phase 3: Attack                                                      #
    # ------------------------------------------------------------------ #
    if 3 in completed:
        log.info("Phase 3: Generation of Strategy and Content... [resumed from checkpoint]")
        attacks = _checkpoint["attacks"]
    else:
        log.info("Phase 3: Generation of Strategy and Content...")
        _snap = dict(llm.get_usage())
        attacker = AttackAgent("Attacker", llm=llm, db=db)
        attacks = attacker.run(profiles, scout_data, variations_count=variations_count)
        _d = _token_delta(llm, _snap)
        phase_tokens[3] = {"agent": "Attack", **_d}
        _log_phase_tokens(3, "Attack", _d)

        completed.add(3)
        _save_checkpoint(run_id, {
            **base_ckpt,
            "completed_phases": list(completed),
            "scout_data": scout_data,
            "profiles": profiles,
            "attacks": attacks,
        })

    # ------------------------------------------------------------------ #
    # Phase 4: Reviewer                                                    #
    # ------------------------------------------------------------------ #
    if 4 in completed:
        log.info("Phase 4: Validation and Delivery... [resumed from checkpoint]")
        final_results = _checkpoint["final_results"]
    else:
        log.info("Phase 4: Validation and Delivery...")
        _snap = dict(llm.get_usage())
        reviewer = ReviewerAgent("Reviewer", llm=llm)
        final_results = reviewer.run(attacks)
        _d = _token_delta(llm, _snap)
        phase_tokens[4] = {"agent": "Reviewer", **_d}
        _log_phase_tokens(4, "Reviewer", _d)

        completed.add(4)
        _save_checkpoint(run_id, {
            **base_ckpt,
            "completed_phases": list(completed),
            "scout_data": scout_data,
            "profiles": profiles,
            "attacks": attacks,
            "final_results": final_results,
        })

    # ------------------------------------------------------------------ #
    # Phase 5: Defensive Analysis                                          #
    # ------------------------------------------------------------------ #
    log.info("Phase 5: Defensive Detection Test (Method: %s)...", detection_method)
    detector = SpearDetector()
    use_ai_detection = (detection_method.lower() == "ai")

    for res in final_results:
        text_to_analyze = res.get("original_content", "")
        defense_report = detector.analyze(text_to_analyze, use_ai=use_ai_detection)
        res["defense_report"] = defense_report

    # Token Usage Report
    total_usage = llm.get_usage()
    total_cost = llm.get_cost()
    log.info("Token Usage — TOTAL: %d (P: %d, C: %d) — cost: %s",
             total_usage['total_tokens'], total_usage['prompt_tokens'], total_usage['completion_tokens'],
             "unknown" if total_cost is None else f"${total_cost:.4f}")

    # Save final results to disk
    if not os.path.exists(config.results_dir):
        os.makedirs(config.results_dir)

    filename = os.path.join(config.results_dir, f"result_{safe_target}_{timestamp}.json")
    with open(filename, "w", encoding="utf-8") as f:
        json.dump(final_results, f, indent=4, ensure_ascii=False)
    log.info("Final results saved to %s", filename)

    # ------------------------------------------------------------------ #
    # Phase 6: Reporting (Pro feature -- requires spearhead-pro package)    #
    # ------------------------------------------------------------------ #
    if _HAS_REPORTS:
        log.info("Phase 6: Generating Report...")
        reporter = ReportingAgent("Reporter")
        token_summary = {
            "phases": phase_tokens,
            "total": {
                "prompt": total_usage["prompt_tokens"],
                "completion": total_usage["completion_tokens"],
                "total": total_usage["total_tokens"],
                "cost_usd": total_cost,
            },
            "model": llm.get_active_model(),
            "provider": llm.provider_name,
        }
        report_filename = reporter.run(scout_data, profiles, final_results, timestamp, safe_target,
                                       token_summary=token_summary)
    else:
        log.info("Phase 6: Report generation skipped (install spearhead-pro for HTML/PDF reports)")
        report_filename = None

    # Remove checkpoint — pipeline completed successfully
    try:
        ckpt_path = _checkpoint_path(run_id)
        if os.path.exists(ckpt_path):
            os.remove(ckpt_path)
    except Exception as e:
        log.warning("Could not remove checkpoint %s: %s", run_id, e)

    return final_results, report_filename


if __name__ == "__main__":
    import argparse

    setup_logging()

    parser = argparse.ArgumentParser(description="SPEARHEAD Pipeline")
    parser.add_argument("target", nargs="*", help="Target description or email")
    parser.add_argument("--clean-db", "-c", action="store_true", help="Clear Neo4j database before running")
    parser.add_argument("--extensions", "-e", nargs="+", help="List of interesting extensions to flag (e.g. .pdf .docx)")

    args = parser.parse_args()

    targets = ["ana.garcia@techcorp.com"]
    if args.target:
        targets = [" ".join(args.target)]

    results = run_pipeline(targets, clean_db=args.clean_db, extensions=args.extensions, mode="full")

    log.info("--- Final Results ---")
    for res in results:
        log.info("Target: %s", res['target'])
        log.info("Original Content: %s", res['original_content'])
        log.info("Review: %s", res['review'])
        log.info("Defense Detection: %s", res['defense_report'])
