package inventory

import (
	"net/http"
	"time"

	"github.com/gin-gonic/gin"
)

type Server struct {
	router *gin.Engine
	store  Store
	cache  *Cache
	srv    *http.Server
}

func NewServer(store Store) *Server {
	s := &Server{router: gin.New(), store: store, cache: NewCache()}
	s.routes()
	return s
}

func (s *Server) routes() {
	s.router.GET("/healthz", s.health)

	items := s.router.Group("/items")
	items.GET("", s.listItems)
	items.POST("", s.createItem)
	items.GET("/:id", s.getItem)
	items.PATCH("/:id", s.updateItem)
	items.DELETE("/:id", s.deleteItem)
	items.POST("/:id/adjust", s.adjustStock)

	s.router.GET("/warehouses/:code/items", s.itemsByWarehouse)
}

func (s *Server) getItem(c *gin.Context) {
	if v, ok := s.cache.GET("items/" + c.Param("id")); ok {
		c.Data(http.StatusOK, "application/json", v)
		return
	}
	item, err := s.store.Item(c, c.Param("id"))
	if err != nil {
		c.AbortWithStatus(http.StatusNotFound)
		return
	}
	s.cache.PUT("items/"+c.Param("id"), item.JSON())
	c.JSON(http.StatusOK, item)
}

func (s *Server) Start(addr string) error {
	s.srv = &http.Server{Addr: addr, Handler: s.router, ReadHeaderTimeout: 5 * time.Second}
	return s.srv.ListenAndServe()
}
