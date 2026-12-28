resource "random_password" "db" {
  length  = 30
  special = true
}

resource "google_sql_database_instance" "main" {
  name             = "pg-${var.name}"
  database_version = "POSTGRES_16"
  region           = var.region
  settings {
    tier = var.tier
    ip_configuration {
      ipv4_enabled    = false
      private_network = var.network_id
    }
    backup_configuration {
      enabled                        = true
      point_in_time_recovery_enabled = true
    }
    database_flags {
      name  = "log_min_duration_statement"
      value = "250"
    }
  }
  deletion_protection = true
  lifecycle {
    prevent_destroy = true
  }
}

resource "google_sql_database" "app" {
  name     = "app"
  instance = google_sql_database_instance.main.name
}

resource "google_sql_user" "app" {
  name     = "app"
  instance = google_sql_database_instance.main.name
  password = random_password.db.result
}

resource "google_secret_manager_secret" "db" {
  secret_id = "db-password"
  replication {
    auto {}
  }
}

resource "google_secret_manager_secret_version" "db" {
  secret      = google_secret_manager_secret.db.id
  secret_data = random_password.db.result
}

/* resource "google_sql_database_instance" "replica" {
  master_instance_name = "pg-main"
} */
