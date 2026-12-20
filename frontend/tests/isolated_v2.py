"""Run v2 Chrome tests with the sibling backend's disposable PostgreSQL harness.

Use the backend data virtual environment (psycopg) and a Java 21 JAVA_HOME.
Production credentials and database connections are unnecessary for this suite.
"""
from pathlib import Path
import os
import secrets
import socket
import subprocess
import sys

frontend = Path(__file__).resolve().parents[1]
backend = Path(os.environ.get("SCAMGUARD_BACKEND_ROOT", frontend.parent.parent / "ScamGuard")).resolve()
os.chdir(backend)
sys.dont_write_bytecode = True
sys.path.insert(0, str(backend / "backend/src/test/regression"))
from db_roles import APP, READER, install
from isolated import isolated
from ui_reader import install_both_revisions

passwords = {role: secrets.token_urlsafe(40) for role in (APP, READER)}
os.environ["SCAMGUARD_CORS_ORIGINS"] = "http://127.0.0.1:4188"
revision = os.environ.get("SCAMGUARD_TEST_REVISION", "2.0")
if revision not in {"2.0", "2.0.1"}:
    raise ValueError("Unsupported test revision")
setup = install_both_revisions if revision == "2.0.1" else install
with isolated(catalog=True, revision=revision, runtime_setup=lambda port, password, data: setup(port, password, data, passwords)) as (sql, http, port):
    if sql("SELECT current_database()") != "scamguard_migration_test" or port == 5432:
        raise RuntimeError("Expected disposable database")
    if int(sql("SELECT count(*) FROM pg_stat_activity WHERE usename='scamguard_app' AND application_name='PostgreSQL JDBC Driver'")) < 1:
        raise RuntimeError("Expected scamguard_app backend connection")
    env = {**os.environ, "SCAMGUARD_ISOLATED_HTTP": f"http://127.0.0.1:{http}", "SCAMGUARD_LEGACY_FIXTURE":"0"}
    if os.environ.get("SCAMGUARD_VERIFY_RESTART") == "1":
        # A separate test-owned JVM can restart without interrupting the fixture's server.
        with socket.socket() as probe:
            probe.bind(("127.0.0.1", 0))
            restart_port = probe.getsockname()[1]
        if restart_port in {5432, 8080, 5173, http, port}:
            raise RuntimeError("Unexpected restart port")
        jar, = [p for p in (backend / "backend/build/libs").glob("*.jar") if not p.name.endswith("-plain.jar")]
        env.update(SCAMGUARD_ISOLATED_HTTP=f"http://127.0.0.1:{restart_port}", SCAMGUARD_TEST_JAR=str(jar),
                   SCAMGUARD_RESTART_PG=str(port), SCAMGUARD_RESTART_APP_PASSWORD=passwords[APP])
    subprocess.run(["npm.cmd", "run", "test:ui", "--", *sys.argv[1:]], cwd=frontend, env=env, check=True)

