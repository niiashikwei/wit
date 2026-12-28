package main

import (
	"github.com/gin-gonic/gin"

	"example.com/blog/controllers"
	"example.com/blog/middleware"
)

func main() {
	r := gin.Default()
	r.LoadHTMLGlob("views/**/*")
	r.Static("/public", "./public")

	r.GET("/", controllers.Home)
	r.GET("/posts/:slug", controllers.ShowPost)
	r.GET("/tags/:tag", controllers.PostsByTag)
	r.GET("/feed.xml", controllers.Feed)
	r.GET("/sitemap.xml", controllers.Sitemap)

	authGroup := r.Group("/auth")
	authGroup.GET("/login", controllers.LoginForm)
	authGroup.POST("/login", controllers.Login)
	authGroup.POST("/logout", controllers.Logout)

	admin := r.Group("/admin")
	admin.Use(middleware.RequireAdmin())
	{
		admin.GET("/", controllers.Dashboard)
		admin.GET("/posts", controllers.AdminPosts)
		admin.GET("/posts/new", controllers.NewPost)
		admin.POST("/posts", controllers.CreatePost)
		admin.GET("/posts/:id/edit", controllers.EditPost)
		admin.POST("/posts/:id", controllers.UpdatePost)
		admin.POST("/posts/:id/delete", controllers.DeletePost)
		admin.POST("/uploads", controllers.Upload)
	}

	r.Run(":3000")
}
