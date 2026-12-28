package routes

import (
	"github.com/gin-gonic/gin"

	"example.com/payments/internal/api"
)

const (
	v1 = "/v1"
	v2 = "/v2"
)

// Register mounts every API version on the engine.
func Register(r *gin.Engine, h *api.Handlers) {
	r.GET("/", h.Index)
	registerVersion(r.Group(v1), h)
	registerVersion(r.Group(v2), h)
	webhooks(r.Group("/webhooks"), h)
}

func registerVersion(g *gin.RouterGroup, h *api.Handlers) {
	g.GET("/payments", h.ListPayments)
	g.POST("/payments", h.CreatePayment)
	g.GET("/payments/:paymentId", h.GetPayment)
	g.POST("/payments/:paymentId/refunds", h.Refund)
	g.Group("/customers").
		GET("", h.ListCustomers).
		POST("", h.CreateCustomer)
}

func webhooks(g gin.IRouter, h *api.Handlers) {
	g.POST("/stripe", h.StripeWebhook)
	g.POST("/adyen", h.AdyenWebhook)
}
