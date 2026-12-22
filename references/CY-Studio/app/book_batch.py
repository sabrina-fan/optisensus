"""Admission control for local book renders and the shared Studio worker pool."""
import ctypes
import os
import re
import shutil
import threading
from collections import deque

import engine

MAX_ITEMS = 30
MAX_PARALLEL = 4
STANDARD_LIMIT = 2
GIB = 1 << 30


def identity(body):
    if not any(k in body for k in ('batchId', 'batchSize', 'batchIndex')):
        return {}
    bid, size, index = (body.get(k) for k in ('batchId', 'batchSize', 'batchIndex'))
    if (not body.get('bookId') or not isinstance(bid, str) or not re.fullmatch(r'[0-9a-f]{16}', bid)
            or type(size) is not int or not 2 <= size <= MAX_ITEMS
            or type(index) is not int or not 1 <= index <= size):
        raise ValueError('批次编号或序号无效，每批请选 2 至 30 条配音。')
    return dict(batchId=bid, batchSize=size, batchIndex=index)


class MemoryStatus(ctypes.Structure):
    _fields_ = [('length', ctypes.c_uint32), ('load', ctypes.c_uint32)] + [
        (name, ctypes.c_uint64) for name in ('total', 'free', 'commitLimit', 'commitFree',
                                           'virtual', 'virtualFree', 'extended')]


def memory():
    if os.name == 'nt':
        info = MemoryStatus()
        info.length = ctypes.sizeof(info)
        if ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(info)):
            return info.free / GIB, info.commitFree / GIB
    # Unknown commit limits: stay at the original conservative worker count.
    return None, None


def space_for(seconds):
    # Match engine.check_render_space's raw frame budget plus room for sources.
    return 1.0 + (seconds or 120) * 30 * 1080 * 1920 * 4 / GIB


class Scheduler:
    def __init__(self, root):
        self.root = root
        self.file = root / '.book-batch.json'
        self.cv = threading.Condition()
        self.waiting = deque()
        self.running = {}
        self.rendering = set()
        self.cpus = os.cpu_count() or 4
        self.max_parallel = min(MAX_PARALLEL, max(1, self.cpus // 4))
        self.modes = ['auto'] + [str(i + 1) for i in range(self.max_parallel)]
        self.mode = 'auto'
        try:
            saved = engine.read(self.file).get('mode')
            if saved in self.modes:
                self.mode = saved
        except (OSError, AttributeError, ValueError):
            pass

    def configure(self, mode):
        if mode not in self.modes:
            raise ValueError('并行数无效，请选择自动或界面中的并行上限。')
        with self.cv:
            engine.write(self.file, {'mode': mode})
            self.mode = mode
            self.cv.notify_all()
            return self._status()

    def _status(self):
        physical, commit = memory()
        available = min(physical, commit) if physical is not None else None
        try:
            disk = shutil.disk_usage(self.root).free / GIB
        except OSError:
            disk = 0
        count = len(self.running)
        active = sum(rec[1] for rec in self.running.values())
        queued = sum(rec[1] for rec in self.waiting)
        # Never count a job waiting for speech, footage or audio as already rendered.
        # Only part of a running renderer's budget is reflected back into capacity.
        charged = len(self.rendering) * 1.7
        if available is None:
            recommended = safe = min(STANDARD_LIMIT, self.max_parallel)
            reason = '暂时无法读取内存，使用保守并行数'
        else:
            recommended = min(self.max_parallel, max(1, int((available + charged - 2.2) / 2.85)))
            safe = min(self.max_parallel, max(0, int((available + charged - 1.8) / 2.55)))
            if not count and available >= 3.5:
                safe = max(1, safe)
            elif available < 4.5:
                safe = 0
            reason = '按处理器和可用内存调节' if self.mode == 'auto' else '按指定上限运行'
        requested = recommended if self.mode == 'auto' else int(self.mode)
        target = min(safe, requested)
        if target < requested:
            reason = '内存余量偏低，暂缓启动新任务' if not target else '内存余量偏低，已降低并行数'
        reserved = sum(rec[2] for rec in self.running.values())
        next_size = next((rec[2] for rec in self.waiting if rec[1]), 0.)
        if disk < 1 or (count and next_size and disk < reserved + next_size):
            target = 0 if disk < 1 else min(target, count)
            reason = '渲染盘空间不足，等待释放空间' if disk < 1 else '正在为已启动的视频预留渲染空间'
        return dict(maxItems=MAX_ITEMS, maxParallel=self.max_parallel, mode=self.mode,
                    recommended=recommended, target=target, active=active, queued=queued,
                    otherActive=count-active, reason=reason, availableGB=round(available or 0, 2),
                    diskFreeGB=round(disk, 1))

    def status(self):
        with self.cv:
            return self._status()

    def put(self, entry, *, direct=False, seconds=None):
        with self.cv:
            self.waiting.append((entry, direct, space_for(seconds) if direct else 0))
            self.cv.notify_all()

    def remove(self, jid):
        with self.cv:
            for i, (entry, direct, _) in enumerate(self.waiting):
                if direct and entry == jid:
                    del self.waiting[i]
                    self.cv.notify_all()
                    return True
            return False

    def get(self):
        with self.cv:
            while True:
                if not self.waiting:
                    self.cv.wait()
                    continue
                state = self._status()
                total = len(self.running)
                for i, (entry, direct, size) in enumerate(self.waiting):
                    if direct:
                        if total >= state['target']:
                            continue
                    elif total >= STANDARD_LIMIT:
                        continue
                    del self.waiting[i]
                    self.running[threading.get_ident()] = (entry, direct, size)
                    return entry
                self.cv.wait(timeout=2.5)

    def rendering_started(self):
        with self.cv:
            self.rendering.add(threading.get_ident())

    def speech_threads(self):
        with self.cv:
            lanes = max(len(self.running), self._status()['target'], 1)
            return min(8, max(1, (self.cpus - 4) // lanes))

    def task_done(self):
        with self.cv:
            self.rendering.discard(threading.get_ident())
            self.running.pop(threading.get_ident())
            self.cv.notify_all()
