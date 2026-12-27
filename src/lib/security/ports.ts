/**
 * What an open port means when the whole internet can reach it.
 *
 *   never   nothing outside our own servers has a reason to connect: databases, caches,
 *           queues, admin consoles. Open means close it.
 *   review  sometimes meant to be public. Someone should say so (it can be marked as
 *           expected), or close it.
 *
 * The list is also what MONTRA's outside test tries. A port not on it is not tested.
 */
export type Risk = 'never' | 'review'
export interface PortInfo { port: number; name: string; risk: Risk; why: string }

const never = (port: number, name: string, why: string): PortInfo => ({ port, name, risk: 'never', why })
const review = (port: number, name: string, why: string): PortInfo => ({ port, name, risk: 'review', why })

const DB = 'A database. Passwords are guessed around the clock once it is reachable.'
const CACHE = 'A cache that often runs without a password. Attackers use it to run commands.'
const QUEUE = 'Internal message traffic between our own servers.'
const ADMIN = 'An administration console.'
const METRICS = 'Tells anyone what runs here and how busy it is.'
const WEB = 'A web program reached around nginx, so without its HTTPS and limits.'

export const PORTS: PortInfo[] = [
  never(23, 'Telnet', 'Sends passwords in the clear.'),
  never(2049, 'NFS file share', 'Shares files with whoever asks.'),
  never(2375, 'Docker', 'Full control of the server without a password.'),
  never(3306, 'MySQL', DB), never(33060, 'MySQL X', DB),
  never(5432, 'PostgreSQL', DB), never(5433, 'PostgreSQL', DB), never(6432, 'PgBouncer', DB),
  never(4369, 'Erlang port mapper', 'Only RabbitMQ’s own servers need it.'),
  never(5601, 'Kibana', ADMIN), never(5672, 'RabbitMQ', QUEUE), never(15672, 'RabbitMQ console', ADMIN), never(25672, 'RabbitMQ cluster', QUEUE),
  never(6032, 'ProxySQL admin', ADMIN), never(6033, 'ProxySQL', DB),
  never(6379, 'Redis', CACHE), never(9851, 'Tile38', CACHE), never(11211, 'Memcached', CACHE), never(7000, 'Redis cluster', CACHE),
  never(8086, 'InfluxDB', DB), never(8123, 'ClickHouse', DB), never(9200, 'Elasticsearch', DB), never(27017, 'MongoDB', DB),
  never(9092, 'Kafka', QUEUE), never(10250, 'Kubernetes node', ADMIN), never(8200, 'Vault', ADMIN),
  never(8428, 'Metrics store', METRICS), never(9428, 'Log store', 'Holds every server’s logs.'), never(9090, 'Prometheus', METRICS),
  review(21, 'FTP', 'Sends passwords in the clear unless set up for TLS.'),
  review(22, 'SSH', 'Safer through Teleport only.'),
  review(1883, 'MQTT', 'Messages in the clear. Fine only if devices in the field need it.'),
  review(3000, 'Web program', WEB), review(4317, 'Telemetry intake', METRICS), review(5000, 'Web program', WEB),
  review(8080, 'Web program', WEB), review(8081, 'Web program', WEB), review(9000, 'Web program', WEB), review(9001, 'Web program', WEB),
  review(9100, 'Server metrics', METRICS), review(9256, 'Process metrics', METRICS), review(10050, 'Zabbix agent', METRICS), review(18080, 'Container metrics', METRICS),
]

const BY = new Map(PORTS.map((p) => [p.port, p]))
export const portInfo = (port: number): PortInfo =>
  BY.get(port) ?? { port, name: 'Unknown service', risk: 'review', why: 'MONTRA does not know what usually listens here.' }
