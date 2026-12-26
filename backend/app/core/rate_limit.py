from collections import defaultdict, deque
import threading
import time
from fastapi import HTTPException, status

from app.core.config import settings


class InMemoryRateLimiter:
    """محدودکننده نرخ درخواست (Sliding Window) با پاکسازی دوره‌ای برای جلوگیری از Brute-Force و مصرف حافظه."""

    MAX_BUCKETS = 10_000

    def __init__(self) -> None:
        self._buckets: dict[str, deque[float]] = defaultdict(deque)
        self._lock = threading.Lock()
        self._ops = 0

    def _prune_stale_locked(self, now: float, max_age: float = 3600.0) -> None:
        stale_keys = [
            key
            for key, q in self._buckets.items()
            if not q or (now - q[-1]) > max_age
        ]
        for key in stale_keys:
            self._buckets.pop(key, None)

    def check(self, key: str, *, max_requests: int, window_seconds: int) -> None:
        if not settings.RATE_LIMIT_ENABLED:
            return
        now = time.monotonic()
        cutoff = now - window_seconds
        with self._lock:
            self._ops += 1
            if self._ops >= 500 or len(self._buckets) > self.MAX_BUCKETS:
                self._ops = 0
                self._prune_stale_locked(now)

            q = self._buckets[key]
            while q and q[0] <= cutoff:
                q.popleft()
            if len(q) >= max_requests:
                retry_after = max(1, int(q[0] + window_seconds - now) + 1)
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail="تعداد درخواست‌های شما بیش از حد مجاز است. لطفاً کمی بعد دوباره تلاش کنید.",
                    headers={"Retry-After": str(retry_after)},
                )
            q.append(now)

    def reset(self) -> None:
        with self._lock:
            self._buckets.clear()
            self._ops = 0


rate_limiter = InMemoryRateLimiter()
