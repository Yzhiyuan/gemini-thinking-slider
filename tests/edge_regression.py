"""Exercise the userscript in a fresh Edge profile with real animation frames."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Event, Thread
from urllib.parse import urlsplit
import os
import shutil
import subprocess
import sys

project = Path(__file__).resolve().parents[1]
browser = shutil.which("microsoft-edge") or shutil.which("msedge")
if not browser:
    browser = str(Path(os.environ["ProgramFiles(x86)"]) / "Microsoft/Edge/Application/msedge.exe")
completed = Event()
report = ""


class TestHandler(BaseHTTPRequestHandler):
    def do_GET(self):
        paths = {"/tests/regression.html": "text/html", "/gemini-thinking-slider.user.js": "text/javascript"}
        path = urlsplit(self.path).path
        if path not in paths:
            self.send_error(404)
            return
        data = (project / path[1:]).read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", paths[path] + "; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_POST(self):
        global report
        if self.path != "/result":
            self.send_error(404)
            return
        report = self.rfile.read(min(8192, int(self.headers["Content-Length"]))).decode()
        self.send_response(204)
        self.end_headers()
        completed.set()

    def log_message(self, *args):
        pass


with ThreadingHTTPServer(("127.0.0.1", 0), TestHandler) as server:
    Thread(target=server.serve_forever, daemon=True).start()
    with TemporaryDirectory(prefix="gemini-slider-test-", ignore_cleanup_errors=True) as profile:
        pointer = "--pointer" in sys.argv
        url = f"http://127.0.0.1:{server.server_port}/tests/regression.html?report" + ("&pointer" if pointer else "")
        debug_args = ["--remote-debugging-port=0"] if pointer else []
        process = subprocess.Popen(
            [browser, "--headless=new", "--disable-gpu", "--disable-background-networking",
             "--disable-extensions", "--no-first-run", *debug_args, f"--user-data-dir={profile}", url],
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        )
        try:
            if pointer:
                subprocess.run(["node", str(project / "tests" / "edge_pointer.cjs"), profile, url], check=True, timeout=18)
            if not completed.wait(40):
                raise RuntimeError("The isolated Edge tab did not finish the regression")
            print(report)
            if "ALL TESTS PASSED" not in report:
                raise SystemExit(1)
        finally:
            process.terminate()
            process.wait(timeout=8)
            server.shutdown()
