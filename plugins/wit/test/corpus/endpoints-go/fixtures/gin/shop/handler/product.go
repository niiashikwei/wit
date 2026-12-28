package handler

import (
	"fmt"
	"net/http"

	"github.com/gin-gonic/gin"
)

// ListProducts godoc
//
//	@Summary	List products
//	@Router		/products [get]
func (h *Handler) ListProducts(c *gin.Context) {
	page := c.DefaultQuery("page", "1")
	products, err := h.store.Products(c, page)
	if err != nil {
		c.AbortWithStatusJSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, products)
}

// GetProduct godoc
//
//	@Router	/products/{sku} [get]
func (h *Handler) GetProduct(c *gin.Context) {
	sku := c.Param("sku")
	if v, ok := c.Get("tenant"); ok {
		sku = fmt.Sprintf("%v/%s", v, sku)
	}
	resp, err := http.Get(h.pricingURL + "/prices/" + sku)
	if err != nil {
		c.Redirect(http.StatusFound, "/products")
		return
	}
	defer resp.Body.Close()
	c.DataFromReader(http.StatusOK, resp.ContentLength, "application/json", resp.Body, nil)
}

func (h *Handler) Debug(c *gin.Context) {
	c.String(http.StatusOK, "GET /api/admin/debug%s", c.Param("action"))
}
