"""Run a foreground RER command in Linux containers whose PID 1 does not reap."""

import ctypes
import os
import signal
import subprocess
import sys


if sys.platform != 'linux' or len(sys.argv) < 2:
    sys.exit('Usage on Linux: python3 scripts/reap-local-processes.py COMMAND [ARGS...]')

PR_SET_CHILD_SUBREAPER = 36
if ctypes.CDLL(None, use_errno=True).prctl(PR_SET_CHILD_SUBREAPER, 1, 0, 0, 0) != 0:
    error = ctypes.get_errno()
    raise OSError(error, os.strerror(error))

child = subprocess.Popen(sys.argv[1:])
for sig in (signal.SIGINT, signal.SIGTERM):
    signal.signal(sig, lambda signum, frame: child.send_signal(signum))

while True:
    pid, status = os.wait()
    if pid == child.pid:
        child.returncode = os.waitstatus_to_exitcode(status)
        sys.exit(child.returncode if child.returncode >= 0 else 128 - child.returncode)
