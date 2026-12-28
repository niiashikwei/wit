import heapq
import queue
from abc import ABC, abstractmethod


class TaskQueue(ABC):
    @abstractmethod
    def put(self, item, priority=0): ...

    @abstractmethod
    def get(self, timeout=None): ...

    @abstractmethod
    def task_done(self): ...

    @abstractmethod
    def qsize(self): ...

    def empty(self):
        return self.qsize() == 0


class HeapTaskQueue(TaskQueue):
    def __init__(self):
        self._heap = []
        self._n = 0

    def put(self, item, priority=0):
        heapq.heappush(self._heap, (priority, self._n, item))
        self._n += 1

    def get(self, timeout=None):
        return heapq.heappop(self._heap)[2]

    def task_done(self):
        pass

    def qsize(self):
        return len(self._heap)


class ThreadedTaskQueue(TaskQueue):
    def __init__(self):
        self._q = queue.PriorityQueue()

    def put(self, item, priority=0):
        self._q.put((priority, item))

    def get(self, timeout=None):
        return self._q.get(timeout=timeout)[1]

    def task_done(self):
        self._q.task_done()

    def qsize(self):
        return self._q.qsize()


class SqsTaskQueue(TaskQueue):
    def __init__(self, client, url):
        self._client = client
        self._url = url

    def put(self, item, priority=0):
        self._client.send_message(QueueUrl=self._url, MessageBody=item)

    def get(self, timeout=None):
        out = self._client.receive_message(QueueUrl=self._url, WaitTimeSeconds=int(timeout or 0))
        return out.get("Messages", [{}])[0].get("Body")

    def task_done(self):
        ...

    def qsize(self):
        raise NotImplementedError("SQS only gives approximate counts")
