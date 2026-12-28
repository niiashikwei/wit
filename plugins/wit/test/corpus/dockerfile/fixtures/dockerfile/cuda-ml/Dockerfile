ARG CUDA=12.4.1
FROM nvidia/cuda:${CUDA}-cudnn-devel-ubuntu22.04 AS cuda-dev
FROM nvidia/cuda:${CUDA}-cudnn-runtime-ubuntu22.04 AS cuda-runtime
FROM cuda-dev AS wheels
RUN pip wheel -w /wheels torch
FROM cuda-runtime AS serve
COPY --from=wheels /wheels /wheels
RUN pip install /wheels/*
FROM serve AS serve-debug
RUN pip install debugpy
FROM cuda-dev AS notebook
RUN pip install jupyterlab
