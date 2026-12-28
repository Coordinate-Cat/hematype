"""Uses the search-as-you-type screen the way a person does, in a real terminal of this system:
    pip install -r test/live.txt && python test/live.py
"""
import os, sys, threading, time
from pathlib import Path
import pyte

sys.stdout.reconfigure(encoding="utf-8")
WINDOWS = sys.platform == "win32"
BIN = os.environ.get("HEMATYPE_BIN") or str(Path(__file__).parent.parent / "cli" / ("hematype.exe" if WINDOWS else "hematype"))
COLS, ROWS = 120, 30


class Terminal:
    def __init__(self, *args):
        env = {**os.environ, "HEMATYPE_LANG": "ja", "TERM": "xterm-256color"}
        self.screen = pyte.Screen(COLS, ROWS)
        self.stream = pyte.ByteStream(self.screen)
        self.raw, self.lock = b"", threading.Lock()
        if WINDOWS:
            import winpty
            self.p = winpty.PtyProcess.spawn([BIN, *args], dimensions=(ROWS, COLS), env=env)
            self.read, self.send = lambda: self.p.read(65536).encode(), lambda s: self.p.write(s)
        else:
            import fcntl, pty, struct, termios
            pid, fd = pty.fork()
            if pid == 0:
                time.sleep(0.3)
                os.execve(BIN, [BIN, *args], env)
            fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", ROWS, COLS, 0, 0))
            self.pid, self.read, self.send = pid, lambda: os.read(fd, 65536), lambda s: os.write(fd, s.encode())
        threading.Thread(target=self.pump, daemon=True).start()

    def pump(self):
        while True:
            try:
                data = self.read()
            except (OSError, EOFError):
                return
            if not data:
                return
            with self.lock:
                self.raw += data
                self.stream.feed(data)

    def text(self):
        with self.lock:
            return "\n".join(self.screen.display)

    def wait(self, *want, seconds=15):
        """Waits until all of `want` are on the screen, and none of what starts with a `!`."""
        end = time.time() + seconds
        while time.time() < end:
            now = self.text()
            if all((w[1:] not in now) if w[0] == "!" else (w in now) for w in want):
                return now
            time.sleep(0.05)
        print(self.text())
        sys.exit(f"FAIL: waited for {want}")

    def ended(self, seconds=10):
        end = time.time() + seconds
        while time.time() < end:
            if not self.p.isalive() if WINDOWS else os.waitpid(self.pid, os.WNOHANG)[0]:
                return
            time.sleep(0.05)
        sys.exit("FAIL: still running")


t = Terminal()
print(t.wait("全 17,", "std.sys.io", "Esc 終了"))
t.send("str, str -> Vec<")
t.wait("末尾に「>」が必要です")
t.send("str>")
print(t.wait("► std.text.split ", "┥ std.text.split ┝━► Vec<str>", "近い順"))
t.send("\x1b[B")
t.wait("► std.text.split_views")
t.send("\x15日本")
t.wait("› 日本")
t.send("\x7f\x7fsplit")
t.wait("› split", "► std.text.split ")
t.send("\x06")
t.wait("!split_once")
t.send("\x06")
t.wait("std.text.split_once")
t.send("\r")
t.ended()
time.sleep(0.5)
assert "std.text.split(s, sep)".encode() in t.raw.replace(b"\x1b[1m", b"").replace(b"\x1b[0m", b""), t.raw[-600:]

t = Terminal("-i", "trim")
t.wait("› trim", "► std.")
t.send("\x1b")
t.ended()

# Without a key press: the figure prints and the program ends.
t = Terminal("-n", "1", "std.text.split")
print(t.wait("┤ std.text.split ├─► Vec<str>", "呼び出し方"))
t.ended()
print("PASS")
