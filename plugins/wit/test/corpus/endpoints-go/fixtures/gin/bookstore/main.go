package main

import (
	"net/http"

	"github.com/gin-gonic/gin"

	"example.com/bookstore/handlers"
)

const apiVersion = "/v1"

func main() {
	r := gin.Default()
	r.GET("/ping", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"message": "pong"})
	})
	r.GET("/healthz", handlers.Health)

	v1 := r.Group("/api" + apiVersion)
	{
		v1.GET("/books", handlers.ListBooks)
		v1.GET("/books/:id", handlers.GetBook)
		v1.POST("/books", handlers.CreateBook)
		v1.PUT("/books/:id", handlers.UpdateBook)
		v1.PATCH("/books/:id", handlers.PatchBook)
		v1.DELETE("/books/:id", handlers.DeleteBook)

		authors := v1.Group("/authors")
		authors.GET("", handlers.ListAuthors)
		authors.GET("/:authorId/books", handlers.BooksByAuthor)
		authors.HEAD("/:authorId", handlers.AuthorExists)
	}

	r.NoRoute(func(c *gin.Context) {
		c.JSON(http.StatusNotFound, gin.H{"error": "not found"})
	})
	r.Static("/assets", "./assets")
	r.Run(":8080")
}
