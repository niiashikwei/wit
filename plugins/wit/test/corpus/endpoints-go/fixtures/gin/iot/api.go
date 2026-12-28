package iot

import (
	g "github.com/gin-gonic/gin"
)

const devicesPath = `/devices`

func Routes(api g.IRoutes) {
	api.GET(devicesPath, listDevices)
	api.POST(devicesPath, registerDevice)
	api.OPTIONS(devicesPath, preflight)
}

func Build() *g.Engine {
	e := g.New()
	Routes(e)
	telemetry := e.Group("/telemetry")
	{
		telemetry.POST("/:deviceId/readings", ingest)
		batch := telemetry.Group("/batch")
		{
			batch.POST("", ingestBatch)
			batch.GET("/:batchId", batchStatus)
		}
	}
	e.GET("/über/status", status)
	return e
}

func listDevices(c *g.Context)    { c.JSON(200, devices()) }
func registerDevice(c *g.Context) { c.Status(201) }
