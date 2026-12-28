package router

import (
	"github.com/gin-gonic/gin"

	"example.com/shop/internal/handler"
	"example.com/shop/internal/middleware"
)

// Setup builds the engine. The Swagger annotations live on the handlers, for example:
//
//	@Router /products [get]
//	@Router /products/{sku} [delete]
func Setup(h *handler.Handler) *gin.Engine {
	engine := gin.New()
	engine.Use(gin.Logger(), gin.Recovery())

	api := engine.Group("/api")
	api.Use(middleware.RequestID())
	registerProducts(api.Group("/products"), h)
	registerOrders(api, h)
	registerAdmin(api.Group("/admin", middleware.AdminOnly()), h)
	return engine
}

func registerProducts(rg *gin.RouterGroup, h *handler.Handler) {
	rg.GET("", h.ListProducts)
	rg.GET("/:sku", h.GetProduct)
	rg.POST("", middleware.Auth(), h.CreateProduct)
	rg.PUT("/:sku", middleware.Auth(), h.ReplaceProduct)
	rg.DELETE("/:sku", middleware.Auth(), h.DeleteProduct)
	rg.GET("/:sku/reviews", h.ListReviews)
	rg.POST("/:sku/reviews", middleware.Auth(), h.AddReview)
}

func registerOrders(rg *gin.RouterGroup, h *handler.Handler) {
	orders := rg.Group("/orders", middleware.Auth())
	orders.GET("", h.ListOrders)
	orders.POST("", h.PlaceOrder)
	orders.GET("/:orderID", h.GetOrder)
	orders.POST("/:orderID/cancel", h.CancelOrder)
	orders.GET("/:orderID/invoice.pdf", h.Invoice)
}

func registerAdmin(rg *gin.RouterGroup, h *handler.Handler) {
	rg.GET("/stats", h.Stats)
	rg.POST("/reindex", h.Reindex)
	rg.Any("/debug/*action", h.Debug)
}
