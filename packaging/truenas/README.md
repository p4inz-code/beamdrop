# BeamDrop on TrueNAS SCALE & Tailscale (CGNAT-Safe)

1. Point `/mnt/tank/beamdrop` in `docker-compose.yml` to your ZFS dataset.
2. Run `docker compose up -d --build` (uses `network_mode: host` for mDNS + LAN/Tailscale discovery).
3. Access `http://<truenas-ip>:5050` or `http://<tailscale-ip>:5050` from any phone or workstation browser with zero port-forwarding.
