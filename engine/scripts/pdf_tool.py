"""Use the same dependency check in the CLI and doctor without a second interpreter startup."""
from __future__ import print_function
import os
import sys


def main():
    job = sys.argv.pop(1)
    try:
        if sys.version_info < (3, 8):
            raise ImportError("Python 3.8 or newer is required")
        try:
            import pymupdf as pdf
        except ImportError:
            if job != "proof":
                raise
            import fitz as pdf  # Legacy PyMuPDF is sufficient for proof text.
        if not hasattr(pdf, "open"):
            raise ImportError("Invalid PyMuPDF module")
    except Exception as exc:
        print("PyMuPDF unavailable: " + str(exc), file=sys.stderr)
        return 86
    if job == "probe":
        print("Python %s / PyMuPDF %s" % (sys.version.split()[0], getattr(pdf, "VersionBind", "available")))
    elif job == "story":
        from story import main as story
        try:
            return story(sys.argv[1:])
        except (ValueError, OSError) as exc:
            print(str(exc),file=sys.stderr)
            return 1
    elif job == "paper":
        from figure_review import main as review
        return review()
    elif job == "proof":
        from check_proof import main as audit
        return audit()
    elif job == "tests":
        import unittest
        suite = unittest.defaultTestLoader.discover(os.path.dirname(os.path.abspath(__file__)))
        return int(not unittest.TextTestRunner().run(suite).wasSuccessful())
    else:
        raise ValueError("Unknown PDF task")


if __name__ == "__main__":
    raise SystemExit(main())
