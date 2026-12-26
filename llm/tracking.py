"""Records training and evaluation runs in MLflow, on this computer unless you say otherwise."""
import contextlib
import importlib.util
import os
from pathlib import Path

from data import ROOT

# MLflow reports how it is used to its makers unless told not to
os.environ.setdefault("MLFLOW_DISABLE_TELEMETRY", "true")
os.environ.setdefault("MLFLOW_DISABLE_AGENT_HINT", "1")

DEFAULT_DB = ROOT / "llm" / "out" / "mlflow.db"
EXPERIMENT = "applee-llm"


def tracking_uri():
    return os.environ.get("MLFLOW_TRACKING_URI") or f"sqlite:///{DEFAULT_DB.as_posix()}"


@contextlib.contextmanager
def run(enabled=True, run_id=None, name=None):
    """Yields the mlflow module inside a run, or None when tracking is off or not installed."""
    if not enabled or importlib.util.find_spec("mlflow") is None:
        if enabled:
            print("MLflow is not installed, so this run is not recorded.")
        yield None
        return
    import mlflow

    uri = tracking_uri()
    artifacts = None
    if uri.startswith("sqlite:///"):  # keep files next to the database, not in the current folder
        folder = Path(uri[len("sqlite:///"):]).resolve().parent
        folder.mkdir(parents=True, exist_ok=True)
        artifacts = (folder / "mlartifacts").as_uri()
    mlflow.set_tracking_uri(uri)
    if mlflow.get_experiment_by_name(EXPERIMENT) is None:
        mlflow.create_experiment(EXPERIMENT, artifact_location=artifacts)
    mlflow.set_experiment(EXPERIMENT)
    with mlflow.start_run(run_id=run_id, run_name=None if run_id else name):  # a crash marks it failed
        yield mlflow
