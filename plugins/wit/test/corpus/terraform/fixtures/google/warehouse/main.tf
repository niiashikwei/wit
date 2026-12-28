data "google_project" "this" {}

resource "google_bigquery_dataset" "analytics" {
  dataset_id = "analytics"
  location   = "EU"
  dynamic "access" {
    for_each = var.readers
    content {
      role          = "READER"
      user_by_email = access.value
    }
  }
}

resource "google_bigquery_table" "events" {
  dataset_id = google_bigquery_dataset.analytics.dataset_id
  table_id   = "events"
  time_partitioning {
    type  = "DAY"
    field = "ts"
  }
  schema = <<EOF
[
  {"name": "ts", "type": "TIMESTAMP", "mode": "REQUIRED"},
  {"name": "payload", "type": "JSON", "description": "resource \"google_bigquery_table\" \"in_schema\" {"}
]
EOF
}

resource "google_bigquery_table" "daily" {
  dataset_id = google_bigquery_dataset.analytics.dataset_id
  table_id   = "daily"
  view {
    use_legacy_sql = false
    query          = <<-SQL
      SELECT DATE(ts) AS day, COUNT(*) AS n
      FROM `${data.google_project.this.project_id}.analytics.events`
      -- resource "google_bigquery_table" "in_sql" {
      GROUP BY day
    SQL
  }
}

resource "google_bigquery_dataset_iam_member" "viewer" {
  dataset_id = google_bigquery_dataset.analytics.dataset_id
  role       = "roles/bigquery.dataViewer"
  member     = "group:analysts@example.com"
}

moved {
  from = google_bigquery_table.daily_view
  to   = google_bigquery_table.daily
}
