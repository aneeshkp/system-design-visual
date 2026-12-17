# Vault policy for the orders service using the transit secrets engine
# ("encryption as a service"). The service can ask Vault for wrapped data keys
# and can decrypt with the "orders" key. It cannot read the key itself,
# rotate it, export it or delete it; that is a separate admin policy.
#
# Setup by an operator (not this service):
#   vault secrets enable transit
#   vault write -f transit/keys/orders type=aes256-gcm96
#   vault policy write orders-transit vault-transit-policy.hcl

# Envelope encryption: get a new data key, wrapped by the "orders" key.
path "transit/datakey/wrapped/orders" {
  capabilities = ["update"]
}

# Small values can be encrypted by Vault directly.
path "transit/encrypt/orders" {
  capabilities = ["update"]
}

# Unwrap data keys or decrypt values.
path "transit/decrypt/orders" {
  capabilities = ["update"]
}

# Re-wrap old ciphertext with the newest key version after a rotation.
path "transit/rewrap/orders" {
  capabilities = ["update"]
}
