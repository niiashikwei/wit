FROM alpine:3.20 AS shelly
RUN printf 'FROM shelly AS printed\n' > /tmp/x \
 && sh -c "echo FROM shelly AS quoted"
RUN echo \
FROM shelly AS continued
