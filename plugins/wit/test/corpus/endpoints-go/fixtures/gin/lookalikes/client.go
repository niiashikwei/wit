package lookalikes

import (
	"context"
	"net/http"

	"github.com/gin-gonic/gin"
	"github.com/go-resty/resty/v2"
	"github.com/labstack/echo/v4"
)

// Usage, in a comment:
//
//	r := gin.Default()
//	r.GET("/commented", handler)
/* v1.POST("/block-commented", handler) */

const usage = `r.GET("/in-raw-string", handler)`

var example = "router.DELETE(\"/in-string\", handler)"

// Dispatcher runs jobs by verb and name; it is no HTTP router.
type Dispatcher struct{ jobs map[string]func() }

func (d *Dispatcher) GET(name string, fn func())  { d.jobs["GET "+name] = fn }
func (d *Dispatcher) POST(name string, fn func()) { d.jobs["POST "+name] = fn }

func wire(d *Dispatcher, client *resty.Client) {
	d.GET("/reports/daily", runDaily)
	d.POST("/reports/rebuild", rebuild)
	client.R().Get("/users/me")
	client.R().SetBody(map[string]string{"name": "x"}).Post("/users")
}

func echoServer() *echo.Echo {
	e := echo.New()
	e.GET("/echo/users", listUsers)
	e.POST("/echo/users", createUser)
	g := e.Group("/echo/admin")
	g.DELETE("/cache", purge)
	return e
}

func callUpstream(ctx context.Context) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, "https://api.example.com/v1/users", nil)
	if err != nil {
		return err
	}
	_, err = http.DefaultClient.Do(req)
	return err
}

func handler(c *gin.Context) {
	c.Header("Link", "</api/v1/users?page=2>; rel=\"next\"")
	routes := gin.RoutesInfo{{Method: "GET", Path: "/from-routes-info"}}
	_ = routes
}
