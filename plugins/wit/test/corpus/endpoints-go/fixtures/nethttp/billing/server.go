package billing

import (
	"net/http"
)

var Mux = http.NewServeMux()

const invoices = "/invoices"

func init() {
	Mux.HandleFunc(http.MethodGet+" "+invoices, listInvoices)
	Mux.HandleFunc(http.MethodPost+" "+invoices, createInvoice)
	Mux.HandleFunc(http.MethodGet+" "+invoices+"/{id}", getInvoice)
	Mux.HandleFunc(http.MethodPost+" "+invoices+"/{id}/pay", payInvoice)
	Mux.HandleFunc(http.MethodPost+" "+invoices+"/{id}/void", voidInvoice)
	Mux.HandleFunc("GET /customers/{customerID}/invoices", invoicesByCustomer)
	Mux.HandleFunc("POST /webhooks/stripe", stripeWebhook)
	Mux.HandleFunc("GET /reports/{year}/{month}", monthlyReport)
	Mux.HandleFunc("GET /reports/{year}/{month}/export.csv", exportReport)
	Mux.Handle("GET /plans/", plansHandler{})
}

func stripeWebhook(w http.ResponseWriter, r *http.Request) {
	sig := r.Header.Get("Stripe-Signature")
	if !verify(sig, webhookSecret()) {
		http.Error(w, "bad signature", http.StatusBadRequest)
	}
}
