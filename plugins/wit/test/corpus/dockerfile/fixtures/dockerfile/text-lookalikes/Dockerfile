FROM busybox:1.36 AS tools
LABEL note="FROM tools AS labelled"
ENV HINT="FROM tools AS env-hint"
HEALTHCHECK CMD wget -qO- http://localhost/ || exit 1
CMD ["sh", "-c", "echo FROM tools AS cmd-stage"]
