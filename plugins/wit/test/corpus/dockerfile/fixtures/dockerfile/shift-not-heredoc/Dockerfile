FROM alpine:3.20 AS calc
RUN echo $((1<<3)) > /n && echo x<<y
FROM calc AS after-calc
