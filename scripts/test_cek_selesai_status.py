import unittest

from scripts.cek_selesai import validate_status_dependencies


class StageOneStatusDependencyTests(unittest.TestCase):
    def setUp(self):
        self.items = [
            {"id": "S1-a", "status": "blocked", "catatan": "pending"},
            {"id": "S1-b", "status": "blocked", "catatan": "pending"},
            {"id": "S1-c", "status": "blocked", "catatan": "pending"},
            {"id": "S1-d", "status": "kuning", "catatan": "pending"},
            {"id": "S1-e", "status": "blocked", "catatan": "pending"},
            {"id": "S1-f", "status": "blocked", "catatan": "pending"},
            {"id": "S1-g", "status": "kuning", "catatan": "pending"},
        ]

    def set_status(self, item_id, status):
        next(item for item in self.items if item["id"] == item_id)["status"] = status

    def test_blue_binance_worker_apk_is_rejected_until_binance_live_is_green(self):
        self.set_status("S1-b", "biru")
        errors = validate_status_dependencies(self.items)
        self.assertTrue(any("S1-b" in error and "S1-a" in error for error in errors))

    def test_blue_android_e2e_is_rejected_until_provider_scanner_and_gate10_are_green(self):
        self.set_status("S1-e", "biru")
        errors = validate_status_dependencies(self.items)
        self.assertTrue(any("S1-e" in error and "S1-a, S1-b, S1-c, S1-d" in error for error in errors))

    def test_blue_is_allowed_when_every_upstream_acceptance_is_green(self):
        for item_id in ("S1-a", "S1-b", "S1-c", "S1-d"):
            self.set_status(item_id, "hijau")
        self.set_status("S1-e", "biru")
        self.set_status("S1-f", "biru")
        self.assertEqual(validate_status_dependencies(self.items), [])

    def test_stage_one_cannot_be_green_while_any_prior_item_is_not_green(self):
        self.set_status("S1-g", "hijau")
        errors = validate_status_dependencies(self.items)
        self.assertTrue(any("S1-g" in error for error in errors))


if __name__ == "__main__":
    unittest.main()
