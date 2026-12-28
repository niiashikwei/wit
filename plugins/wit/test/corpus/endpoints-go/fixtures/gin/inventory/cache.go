package inventory

import (
	"sync"
	"time"
)

// Cache is a tiny TTL cache whose verbs read like HTTP's.
type Cache struct {
	mu    sync.Mutex
	items map[string]entry
}

type entry struct {
	value   []byte
	expires time.Time
}

func NewCache() *Cache { return &Cache{items: map[string]entry{}} }

func (c *Cache) GET(key string) ([]byte, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	e, ok := c.items[key]
	if !ok || time.Now().After(e.expires) {
		return nil, false
	}
	return e.value, true
}

func (c *Cache) PUT(key string, value []byte) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.items[key] = entry{value: value, expires: time.Now().Add(time.Minute)}
}

func (c *Cache) DELETE(key string) {
	c.mu.Lock()
	defer c.mu.Unlock()
	delete(c.items, key)
}

func warm(c *Cache) {
	c.PUT("/items/featured", []byte("[]"))
	c.DELETE("/items/stale")
	c.GET("/items/featured")
}
