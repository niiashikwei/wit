variable "node_groups" {
  type = map(object({
    instance_types = list(string)
    desired        = number
    max            = number
    min            = number
  }))
}
