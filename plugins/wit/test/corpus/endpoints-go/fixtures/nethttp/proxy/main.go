package main

import (
	"fmt"
	"net/http"
	"net/http/httputil"
	"net/url"
	"os"
)

const apiPrefix = "/api/"

func main() {
	target, _ := url.Parse(os.Getenv("UPSTREAM_URL"))
	proxy := httputil.NewSingleHostReverseProxy(target)
	http.Handle(apiPrefix, proxy)
	http.Handle("GET /status", http.HandlerFunc(status))
	for _, v := range []string{"v1", "v2"} {
		http.Handle(fmt.Sprintf("/%s/", v), proxy)
	}
	healthPath := os.Getenv("HEALTH_PATH")
	http.HandleFunc(healthPath, health)
	http.HandleFunc("PURGE /cache", purge)
	http.HandleFunc("https://deploy:pa55w0rd@internal.example.com/admin", admin)
	http.ListenAndServe(":9000", nil)
}
