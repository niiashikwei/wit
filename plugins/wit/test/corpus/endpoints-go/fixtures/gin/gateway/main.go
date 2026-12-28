package main

import (
	"log"
	"os"

	"github.com/gin-gonic/gin"

	"example.com/gateway/internal/proxy"
	"example.com/gateway/internal/server"
)

func main() {
	gin.SetMode(gin.ReleaseMode)
	r := server.NewEngine()
	r.GET("/version", func(c *gin.Context) { c.String(200, os.Getenv("GIT_SHA")) })
	r.Any("/proxy/*path", proxy.Forward)
	if err := r.Run(); err != nil {
		log.Fatal(err)
	}
}
