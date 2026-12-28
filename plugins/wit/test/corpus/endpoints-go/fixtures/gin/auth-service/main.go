package main

import (
	"log"
	"net/http"
	"os"

	"github.com/gin-gonic/gin"
)

const (
	basePath   = "/auth"
	tokensPath = basePath + "/tokens"
	maxRetries = 3
)

var router = gin.New()

func init() {
	router.Use(gin.Recovery())
}

func main() {
	router.POST(basePath+"/login", login)
	router.POST(basePath+"/logout", logout)
	router.Handle(http.MethodPost, tokensPath, issueToken)
	router.Handle("DELETE", tokensPath+"/:jti", revokeToken)
	router.Match([]string{http.MethodGet, http.MethodHead}, "/.well-known/jwks.json", jwks)
	router.Any("/oauth/callback", oauthCallback)

	admin := router.Group("/", gin.BasicAuth(gin.Accounts{
		"admin": "s3cr3t-Passw0rd",
		"ops":   "hunter2",
	}))
	admin.GET("admin/sessions", listSessions)
	admin.DELETE("admin/sessions/:id", killSession)

	port := os.Getenv("PORT")
	if port == "" {
		port = "8080"
	}
	log.Fatal(router.Run(":" + port))
}
