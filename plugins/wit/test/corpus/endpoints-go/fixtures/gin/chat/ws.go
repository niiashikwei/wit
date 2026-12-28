package chat

import (
	"fmt"
	"net/http"

	"github.com/gin-gonic/gin"
	"github.com/gorilla/websocket"
)

const roomsPrefix = "/rooms"

var upgrader = websocket.Upgrader{ReadBufferSize: 1024, WriteBufferSize: 1024}

func Mount(engine *gin.Engine, hub *Hub) {
	engine.LoadHTMLGlob("templates/*")
	engine.StaticFile("/favicon.ico", "./static/favicon.ico")
	engine.GET("/", func(c *gin.Context) { c.HTML(http.StatusOK, "index.tmpl", nil) })

	rooms := engine.Group(roomsPrefix)
	rooms.GET("", hub.ListRooms)
	rooms.POST("", hub.CreateRoom)
	rooms.GET("/:room/ws", func(c *gin.Context) { serveWS(hub, c) })
	rooms.GET("/:room/stream", hub.Stream)
	rooms.GET("/:room/history/*cursor", hub.History)

	for _, kind := range []string{"public", "private"} {
		rooms.GET(fmt.Sprintf("/%s/count", kind), hub.Count)
	}
	legacy := "/legacy/rooms"
	engine.GET(legacy, hub.ListRooms)
}

func serveWS(hub *Hub, c *gin.Context) {
	conn, err := upgrader.Upgrade(c.Writer, c.Request, nil)
	if err != nil {
		c.AbortWithStatus(http.StatusBadRequest)
		return
	}
	hub.Join(c.Param("room"), conn)
}
