package server

import (
	"github.com/prometheus/client_golang/prometheus"
	"github.com/prometheus/client_golang/prometheus/promauto"
)

// Presence is still single-instance: rooms, peers and online sets live in this
// process. These metrics make the limits observable on /metrics; see
// docs/adr/0001-presence-scale-out.md for the scale-out triggers.
var (
	presenceRoomClients = promauto.NewGaugeVec(prometheus.GaugeOpts{
		Namespace: "nanchang",
		Subsystem: "presence",
		Name:      "room_clients",
		Help:      "Current presence WebSocket clients per line on this instance.",
	}, []string{"room"})

	presenceRoomFull = promauto.NewCounter(prometheus.CounterOpts{
		Namespace: "nanchang",
		Subsystem: "presence",
		Name:      "room_full_total",
		Help:      "Presence connections rejected with room_full because every line was at capacity.",
	})

	presenceSendDropped = promauto.NewCounter(prometheus.CounterOpts{
		Namespace: "nanchang",
		Subsystem: "presence",
		Name:      "send_dropped_total",
		Help:      "Presence frames dropped because the per-client send buffer was full.",
	})

	presenceBroadcastSeconds = promauto.NewHistogram(prometheus.HistogramOpts{
		Namespace: "nanchang",
		Subsystem: "presence",
		Name:      "broadcast_duration_seconds",
		Help:      "Time spent building and enqueueing one 10 Hz peer broadcast tick.",
		Buckets:   []float64{0.001, 0.002, 0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1},
	})
)

// updateRoomGaugeLocked records the room size; callers must hold h.mu.
func (h *Hub) updateRoomGaugeLocked(room string) {
	presenceRoomClients.WithLabelValues(room).Set(float64(len(h.rooms[room])))
}
