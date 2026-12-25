"""Exercise the operator-facing commands in throwaway directories."""

import csv
from pathlib import Path
import subprocess
import sys
import tempfile
import time
import unittest


ROOT = Path(__file__).resolve().parents[1]


class PreparationTests(unittest.TestCase):
    def setUp(self):
        work = tempfile.TemporaryDirectory()
        self.addCleanup(work.cleanup)
        self.work = Path(work.name)

    def cli(self, *args, check=True):
        result = subprocess.run(
            [sys.executable, ROOT / "tools/prepare.py", *args],
            cwd=self.work, capture_output=True, text=True,
        )
        if check:
            self.assertEqual(result.returncode, 0, result.stderr)
        return result

    def plan(self, suite):
        path = self.work / "run" / f"{suite}.csv"
        self.cli("plan", suite, path)
        with path.open(encoding="utf-8-sig", newline="") as handle:
            return list(csv.DictReader(handle))

    def test_smoke_preserves_each_decision_and_device_handoff(self):
        rows = self.plan("smoke")
        self.assertCountEqual(
            [(r["场景"], r["设备顺序"]) for r in rows],
            [("J01", "mac"), ("J02-A", "mac→ios→web"), ("J02-B", "mac→android→web"),
             ("J03", "mac"), ("J04", "web"), ("J05", "android"),
             ("J08", "web→mac"), ("J20", "web")],
        )
        for row in rows:
            self.assertEqual(row["状态"], "NOT_RUN")
            self.assertTrue(row["决定性证据"])
            self.assertEqual(row["实际结果"], "")
            self.assertEqual(row["证据位置"], "")

    def test_broader_plans_include_each_prior_combination_once(self):
        previous = set()
        for suite, size in [("smoke", 8), ("core", 39), ("full", 124)]:
            rows = self.plan(suite)
            keys = {(r["场景"], r["设备顺序"]) for r in rows}
            self.assertEqual(len(rows), size)
            self.assertEqual(len(keys), size)
            self.assertLess(previous, keys)
            previous = keys
        self.assertEqual(len({scenario for scenario, _ in previous}), 33)
        self.assertIn(("J16-B", "ios"), previous)
        self.assertIn(("J24", "mac→android"), previous)
        self.assertIn(("J27", "linux→web"), previous)
        self.assertIn(("J28", "mac→ios"), previous)
        # Every regression journey is scheduled. Exploratory E files stay out.
        self.assertEqual(
            {ROOT / r["步骤文件"] for r in rows},
            set((ROOT / "journeys").glob("J[0-9]*.md")),
        )
        for row in rows:
            self.assertTrue(row["用户目标"])
            self.assertTrue(row["决定性证据"])
            instructions = (ROOT / row["步骤文件"]).read_text(encoding="utf-8")
            self.assertIn(row["场景"], instructions)

    def test_existing_run_is_preserved_with_a_clear_retry_instruction(self):
        path = self.work / "results.csv"
        path.write_bytes(b"prior run")
        result = self.cli("plan", "smoke", path, check=False)
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(path.read_bytes(), b"prior run")
        self.assertIn("换一个文件名", result.stderr)

    def fixture(self):
        root = Path(self.cli("fixture", "--parent", self.work).stdout.strip())
        self.assertEqual(root.parent.resolve(), self.work.resolve())
        return root / "demo"

    def test_fixture_is_an_isolated_clean_checkout_with_known_baseline(self):
        demo = self.fixture()
        self.assertRegex((demo / "marker.txt").read_text(), r"^[1-9][0-9]{7}\n\Z")
        self.assertEqual((demo / "status.txt").read_bytes(), b"pending\n")
        self.assertEqual((demo / "keep.txt").read_bytes(), b"original\n")
        git = lambda *args: subprocess.check_output(["git", *args], cwd=demo, text=True)
        self.assertEqual(git("branch", "--show-current"), "main\n")
        self.assertEqual(git("status", "--porcelain"), "")
        self.assertEqual(git("remote"), "")
        self.assertEqual(git("show", "HEAD:status.txt"), "pending\n")
        (demo / "status.txt").write_text("prior-run\n")
        other = self.fixture()
        self.assertNotEqual(demo, other)
        self.assertEqual((demo / "status.txt").read_text(), "prior-run\n")
        self.assertEqual((other / "status.txt").read_text(), "pending\n")

    def test_review_oracle_rejects_bad_output_and_duplicates(self):
        demo = self.fixture()
        for content, code, message in [
            ("draft\n", 1, "FAIL"), ("ready\n", 0, "PASS"),
            ("ready\nready\n", 1, "FAIL"),
        ]:
            (demo / "status.txt").write_text(content)
            result = subprocess.run(["sh", "verify.sh"], cwd=demo, text=True, capture_output=True)
            self.assertEqual(result.returncode, code, result.stderr)
            self.assertEqual(result.stdout, message + "\n")

    def test_parallel_gate_waits_for_the_matching_release(self):
        demo = self.fixture()
        (demo / "release-A").touch()
        with subprocess.Popen(["sh", "wait.sh", "B"], cwd=demo, text=True,
                              stdout=subprocess.PIPE, stderr=subprocess.PIPE) as proc:
            try:
                deadline = time.monotonic() + 5
                while not (demo / "started-B").exists() and time.monotonic() < deadline:
                    if proc.poll() is not None:
                        self.fail(proc.stderr.read() or "finished before release-B")
                    time.sleep(0.03)
                self.assertTrue((demo / "started-B").is_file())
                self.assertIsNone(proc.poll())
                (demo / "release-B").touch()
                output, errors = proc.communicate(timeout=5)
                self.assertEqual(proc.returncode, 0, errors)
                self.assertEqual(output, "DONE-B\n")
            finally:
                if proc.poll() is None:
                    proc.kill()
