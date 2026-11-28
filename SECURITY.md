# Security policy

## Reporting a vulnerability

Please do **not** report a security problem in a public issue, pull request or
forum post.

Report it privately through GitHub instead: open the **Security** tab of this
repository, then **Report a vulnerability**.

No such button? Private reporting is not enabled yet: open an issue that only
asks the maintainers for a private contact, without any detail of the problem,
and send the report there.

Include, when you can:

- the version of the integration and of Gladys;
- the read head used (raw SML over TCP or Tasmota) and the meter model;
- what an attacker can do, and the steps to reproduce it;
- the log lines that help (remove passwords, IP addresses and meter ids
  first).

The fix ships as a new version of the integration, and the advisory is
published once users can update.

## Supported versions

Only the latest release receives security fixes: update the integration from
Gladys before reporting a problem.

## Scope

In scope: the code of this repository and the Docker image it publishes —
notably the SML decoder, which parses bytes received from the network, and
the handling of the Tasmota web password.

Out of scope: Gladys Assistant itself (see its
[security policy](https://github.com/GladysAssistant/Gladys/security/policy)),
the read heads and their firmware (Tasmota, ser2net…), and the meters.

## Hardening notes

- The integration only opens outbound connections to the read heads listed
  in its configuration; it exposes no port.
- The read head protocols (raw SML over TCP, Tasmota HTTP) are not
  encrypted: keep the read heads on a trusted network.
- The Tasmota password is stored as a `secret` field by Gladys and is never
  written to the logs.
- The container runs as an unprivileged user on a read-only root
  filesystem; it only writes to `/data` (known meters and daily baselines).
