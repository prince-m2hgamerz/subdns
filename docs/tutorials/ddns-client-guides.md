# DDNS client guides

SubDNS exposes both a standard DynDNS-compatible endpoint and a REST endpoint. The examples below update `home.m2hio.in` with a SubDNS API key. Replace the hostname and key with your own values.

## ddclient

Install [ddclient](https://github.com/ddclient/ddclient), then add a provider block to `/etc/ddclient.conf`:

```conf
period = 300
protocol = dyndns2
ssl = true
server = subdns.m2hio.in
login = YOUR_SUBDNS_API_KEY
password = YOUR_SUBDNS_API_KEY
home.m2hio.in
```

The DynDNS protocol uses the standard `/api/nic/update` path. Run `sudo ddclient -daemon=0 -verbose` once to verify the configuration, then enable the service supplied by your operating system.

## OpenWrt `luci-app-ddns`

Install `luci-app-ddns` and create a custom HTTP(S) service with these values:

- **Lookup hostname**: `home.m2hio.in`
- **DDNS server**: `subdns.m2hio.in`
- **DDNS server path**: `/api/nic/update?hostname=[DOMAIN]&myip=[IP]`
- **Username**: your SubDNS API key
- **Password**: your SubDNS API key
- **Use HTTPS**: enabled

OpenWrt sends HTTP Basic Authentication with the username and password. Keep the key in the router's protected configuration and use the built-in log view to confirm a `good` or `nochg` response.

## curl and a systemd timer

A one-shot update can use the REST endpoint with a bearer key. `myip=AUTO` lets SubDNS use the request's public address.

```bash
curl --fail-with-body --silent --show-error \\
  -H "Authorization: Bearer YOUR_SUBDNS_API_KEY" \\
  "https://subdns.m2hio.in/api/ddns/update?hostname=home.m2hio.in&myip=AUTO"
```

Create `/usr/local/bin/subdns-ddns` with that command, then make it executable. Create `/etc/systemd/system/subdns-ddns.service`:

```ini
[Unit]
Description=Update the SubDNS dynamic hostname

[Service]
Type=oneshot
ExecStart=/usr/local/bin/subdns-ddns
```

Create `/etc/systemd/system/subdns-ddns.timer`:

```ini
[Unit]
Description=Refresh the SubDNS dynamic hostname

[Timer]
OnBootSec=5min
OnUnitActiveSec=5min
Persistent=true

[Install]
WantedBy=timers.target
```

Enable the timer with:

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now subdns-ddns.timer
systemctl list-timers subdns-ddns.timer
```

Do not commit API keys to a repository. For a shared server, put the key in a root-readable environment file and reference it from the service instead of embedding it in a world-readable script.
