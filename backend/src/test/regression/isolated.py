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
def isolated():
    pg = Path(os.environ.get("PG_BIN", r"C:\Program Files\PostgreSQL\18\bin"))
    java = Path(os.environ["JAVA_HOME"]) / "bin/java.exe"
    jar, = [p.resolve() for p in Path("backend/build/libs").glob("*.jar") if not p.name.endswith("-plain.jar")]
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
        run(pg/"pg_ctl", "-D", data, "-l", root/"postgres.log", "-o", f"-h 127.0.0.1 -p {port}", "-w", "start")
        stack.callback(run, pg/"pg_ctl", "-D", data, "-w", "stop", "-m", "fast")
        psql = [pg/"psql", "-X", "-w", "-qAt", "-v", "ON_ERROR_STOP=1", "-h", "127.0.0.1",
                "-p", str(port), "-U", "regression36", "-d", "postgres"]
        run(*psql, "-f", "database/schema.sql", "-f", "database/constraints.sql")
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
        env.update(SPRING_DATASOURCE_URL=f"jdbc:postgresql://127.0.0.1:{port}/postgres",
                   SPRING_DATASOURCE_USERNAME="regression36", SPRING_DATASOURCE_PASSWORD=password)
        logpath = root / "spring.log"
        log = stack.enter_context(logpath.open("wb"))
        server = subprocess.Popen([java, "-jar", jar, "--server.address=127.0.0.1", "--server.port=0",
                                  "--scamguard.ai.enabled=false", "--scamguard.seed.job-enabled=false",
                                  "--scamguard.seed.side-enabled=false"], stdout=log, stderr=subprocess.STDOUT, env=env)
        def stop():
            server.terminate()
            try:
                server.wait(timeout=15)
            except subprocess.TimeoutExpired:
                server.kill()
                server.wait()
        stack.callback(stop)
        for _ in range(180):
            match = re.search(r"Tomcat started on port (\d+)", logpath.read_text(encoding="utf-8", errors="replace"))
            if match:
                http_port = int(match[1])
                if http_port == 8080:
                    raise RuntimeError("Unexpected development port")
                yield sql, http_port, port
                return
            if server.poll() is not None:
                raise RuntimeError(f"Temporary Spring Boot exited with {server.returncode}")
            time.sleep(0.5)
        raise RuntimeError("Temporary Spring Boot startup timed out")

