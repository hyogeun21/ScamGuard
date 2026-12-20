"""Run from the repository root after bootJar. Never connects to a pre-existing service."""
from contextlib import ExitStack, contextmanager
from pathlib import Path
import json
import os
import re
import secrets
import socket
import subprocess
import tempfile
import time


@contextmanager
def isolated(catalog=False, junit=False, runtime_setup=None, revision="2.0", extended=False, backup=None, before_seed=None, on_ready=None,
             verification_server=None):
    pg = Path(os.environ.get("PG_BIN", r"C:\Program Files\PostgreSQL\18\bin"))
    java = Path(os.environ["JAVA_HOME"]) / "bin/java.exe"
    with tempfile.TemporaryDirectory(prefix="scamguard-regression36-") as directory, ExitStack() as stack:
        root = Path(directory)
        data = root / "pgdata"
        password = secrets.token_hex(32)
        pwfile = root / "init-password"
        pwfile.write_text(password, encoding="ascii")
        env = {**os.environ, "PGPASSWORD": password, "PGCLIENTENCODING": "UTF8"}
        def run(*args):
            subprocess.run(args, env=env, check=True, stdout=subprocess.DEVNULL)
        run(pg/"initdb", "-D", data, "-U", "regression36", "--pwfile="+str(pwfile),
            "-A", "scram-sha-256", "-E", "UTF8", "--locale=C")
        pwfile.unlink()
        with socket.socket() as probe:
            probe.bind(("127.0.0.1", 0))
            port = probe.getsockname()[1]
        if port in (5432, 8080):
            raise RuntimeError("Reserved development port")
        subprocess.run([pg/"pg_ctl", "-D", data, "-l", root/"postgres.log", "-o", f"-h 127.0.0.1 -p {port}", "-w", "start"],
                       env=env, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        stack.callback(run, pg/"pg_ctl", "-D", data, "-w", "stop", "-m", "fast")
        psql = [pg/"psql", "-X", "-w", "-qAt", "-P", "pager=off", "-v", "ON_ERROR_STOP=1", "-h", "127.0.0.1",
                "-p", str(port), "-U", "regression36", "-d", "postgres"]
        run(pg/"createdb", "-w", "-h", "127.0.0.1", "-p", str(port), "-U", "regression36", "scamguard_migration_test")
        psql[-1] = "scamguard_migration_test"
        if backup is not None:
            if not (extended and catalog and not junit and runtime_setup is None):
                raise ValueError("Unexpected restore configuration")
            run(pg/"pg_restore","-w","-h","127.0.0.1","-p",str(port),"-U","regression36",
                "-d","scamguard_migration_test","--exit-on-error","--single-transaction",
                "--no-owner","--no-privileges",str(backup))
        else:
            run(*psql, "-f", "database/schema.sql", "-f", "database/constraints.sql")
            if junit:
                run(*psql, "-f", "backend/src/test/regression/pre_v2_history.sql")
            run(*psql, "-v", "target_db=scamguard_migration_test", "-f", "database/migrations/v2/02_account_history.sql",
                "-f", "database/migrations/v2/03_verify.sql")
            if not catalog:
                run(*psql, "-f", "backend/src/test/regression/legacy_fixture.sql")
        client = stack.enter_context(subprocess.Popen(psql, env=env, stdin=subprocess.PIPE,
                                     stdout=subprocess.PIPE, text=True, encoding="utf-8"))
        stack.callback(client.stdin.close)
        def sql(statement):
            client.stdin.write(statement.rstrip(";") + ";\n\\echo END_OF_QUERY\n")
            client.stdin.flush()
            rows = []
            for line in client.stdout:
                if line.rstrip() == "END_OF_QUERY":
                    return "\n".join(rows)
                rows.append(line.rstrip("\r\n"))
            raise RuntimeError("Temporary psql connection closed")
        if Path(sql("SHOW data_directory")).resolve() != data.resolve():
            raise RuntimeError("Unexpected database directory")
        if catalog and backup is None:
            sql("INSERT INTO scenario(scenario_id,title) VALUES ('JOB','JOB'),('SIDE','SIDE')")
        if extended and backup is None:
            if revision != "2.0.1" or not catalog:
                raise ValueError("Extended tests require the 2.0.1 catalog")
            sql("INSERT INTO scenario(scenario_id,title,is_active) VALUES ('INV','투자',false),('TRAVEL','예약',false)")
        runtime_user, runtime_password = "regression36", password
        if before_seed is not None:
            before_seed(sql)
        seed_on_start = catalog
        if runtime_setup is not None:
            runtime_user, runtime_password = runtime_setup(port, password, data)
            seed_on_start = False
        env.update(SPRING_DATASOURCE_URL=f"jdbc:postgresql://127.0.0.1:{port}/scamguard_migration_test",
                   SCAMGUARD_COOKIE_SECURE="false",
                   SPRING_DATASOURCE_USERNAME=runtime_user, SPRING_DATASOURCE_PASSWORD=runtime_password)
        env.update(SCAMGUARD_SEED_CATALOG_REVISION=revision, SCAMGUARD_PLAY_CATALOG_REVISION=revision)
        if junit:
            env.update(SCAMGUARD_HTTP_TEST_DB_URL=env["SPRING_DATASOURCE_URL"], SCAMGUARD_INVESTIGATION_DB_TEST="true")
            subprocess.run(["cmd.exe", "/c", "gradlew.bat", "--console=plain", "build", "--rerun-tasks"],
                           cwd="backend", env=env, check=True)
            yield sql, None, port
            return
        jar, = [p.resolve() for p in Path("backend/build/libs").glob("*.jar") if not p.name.endswith("-plain.jar")]
        if verification_server is not None:
            if not extended or backup is not None or runtime_user != "scamguard_app" or seed_on_start:
                raise ValueError("Verification requires a fresh isolated application database")
            with verification_server(java, jar, env) as http_port:
                yield sql, http_port, port
            return
        logpath = root / "spring.log"
        log = stack.enter_context(logpath.open("wb"))
        server = subprocess.Popen([java, "-jar", jar, "--server.address=127.0.0.1", "--server.port=0",
                                  "--scamguard.ai.enabled=false", f"--scamguard.seed.inv-enabled={str(extended and seed_on_start).lower()}",
                                  f"--scamguard.seed.travel-enabled={str(extended and seed_on_start).lower()}", f"--scamguard.seed.job-enabled={str(seed_on_start).lower()}",
                                  f"--scamguard.seed.side-enabled={str(seed_on_start).lower()}", "--server.servlet.session.timeout=1m"],
                                  stdout=log, stderr=subprocess.STDOUT, env={k: v for k, v in env.items() if k != "PGPASSWORD"})
        def stop():
            server.terminate()
            try:
                server.wait(timeout=15)
            except subprocess.TimeoutExpired:
                server.kill()
                server.wait()
        stack.callback(stop)
        for _ in range(420):
            logtext = logpath.read_text(encoding="utf-8", errors="replace")
            match = re.search(r"Tomcat started on port (\d+)", logtext)
            if match:
                http_port = int(match[1])
                if http_port == 8080:
                    raise RuntimeError("Unexpected development port")
                if catalog and int(sql(f"SELECT count(*) FROM scenario_case WHERE coalesce(content->>'contentRevision',content->>'contentVersion')='{revision}'")) < (72 if extended else 36):
                    if server.poll() is not None: raise RuntimeError("Catalog initialization failed")
                    time.sleep(0.25)
                    continue
                if on_ready is not None:
                    on_ready(env, http_port, stop)
                yield sql, http_port, port
                return
            if server.poll() is not None:
                raise RuntimeError(f"Temporary Spring Boot exited with {server.returncode}")
            time.sleep(0.5)
        raise RuntimeError("Temporary Spring Boot startup timed out")



if __name__ == "__main__":
    with isolated(junit=True):
        print("Gradle tests completed on the isolated migrated database.")
