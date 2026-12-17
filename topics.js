/* Topics for "System design, animated".
   To add a topic, append an object to TOPICS (see the README in the repo root).
   Node: {id, label, sub, x, y, w, h, kind: box|user|db|pod|doc|zone|tag, hidden}
   x and y are the centre, on a canvas 340 wide and scene.h tall.
   Step actions: ['go',a,b,'text'] request, ['ret',a,b,'text'] reply, ['no',a,b,'text'] refused,
   ['pulse',id], ['wait',ms], ['on',id], ['off',id], ['sub',id,'text'], ['label',id,'text'],
   ['bad',id], ['ok',id], ['hl',id], ['dim',id], ['clear',id], ['link',a,b], ['hot',a,b], ['unlink',a,b].
   Prefix '&' (for example '&go') to run alongside the previous packet. */

window.TRACKS = [
  { id: 'edge', name: 'Edge and networking' },
  { id: 'identity', name: 'Identity and access' },
  { id: 'data', name: 'Data' },
  { id: 'scale', name: 'Scaling and reliability' },
  { id: 'k8s', name: 'Kubernetes' },
  { id: 'mesh', name: 'Service mesh and certificates' },
  { id: 'ai', name: 'AI inference systems' }
];

window.HERO = {
  h: 270, alt: 'A request travelling from a browser through DNS, a CDN, a load balancer, a gateway and a service to a cache and database',
  intro: 'The journey of one request, from your browser to the database and back.',
  nodes: [
    { id: 'u', label: 'Browser', kind: 'user', x: 50, y: 40 },
    { id: 'dns', label: 'DNS', sub: 'name to IP', x: 170, y: 40 },
    { id: 'cdn', label: 'CDN edge', sub: 'near you', x: 290, y: 40 },
    { id: 'lb', label: 'Load bal.', sub: 'healthy pick', x: 290, y: 135 },
    { id: 'gw', label: 'Gateway', sub: 'auth, routes', x: 170, y: 135 },
    { id: 'svc', label: 'Cart svc', sub: '3 pods', kind: 'pod', x: 50, y: 135 },
    { id: 'c', label: 'Cache', sub: 'Redis', x: 50, y: 232 },
    { id: 'db', label: 'Database', kind: 'db', x: 170, y: 232 }
  ],
  links: [['u', 'dns'], ['u', 'cdn'], ['cdn', 'lb'], ['lb', 'gw'], ['gw', 'svc'], ['svc', 'c'], ['svc', 'db']],
  steps: [
    { say: 'Your browser asks DNS where shop.example lives and gets back an IP address.', do: [['go', 'u', 'dns', 'shop.example?'], ['ret', 'dns', 'u', '203.0.113.7']] },
    { say: 'It connects to the nearest CDN edge. Images and scripts come straight from there.', do: [['go', 'u', 'cdn', 'GET /logo.png'], ['ret', 'cdn', 'u', 'cached']] },
    { say: 'The cart API is personal, so the edge passes it on to the load balancer.', do: [['go', 'u', 'cdn', 'GET /api/cart'], ['go', 'cdn', 'lb', '/api/cart']] },
    { say: 'The load balancer picks a healthy gateway. The gateway checks the JWT and routes to the cart service.', do: [['go', 'lb', 'gw', 'Bearer JWT'], ['sub', 'gw', 'token ok'], ['go', 'gw', 'svc', 'user 42']] },
    { say: 'The service checks the cache first. A miss costs one trip to the database, then it fills the cache.', do: [['go', 'svc', 'c', 'cart:42?'], ['ret', 'c', 'svc', 'miss'], ['go', 'svc', 'db', 'SELECT'], ['ret', 'db', 'svc', 'rows'], ['go', 'svc', 'c', 'SET 60s'], ['sub', 'c', 'cart:42 kept']] },
    { say: 'The answer travels back the same way. Every box on this path has its own section below.', do: [['ret', 'svc', 'gw', '200'], ['ret', 'gw', 'lb', '200'], ['ret', 'lb', 'cdn', '200'], ['ret', 'cdn', 'u', '200 OK']] }
  ]
};

window.NEXT = [
  'Consistent hashing in depth', 'Idempotency keys and exactly-once myths', 'Leader election with Raft',
  'Kafka partitions and consumer groups', 'WebSockets and server-sent events', 'gRPC and protobuf',
  'Saga pattern for distributed transactions', 'Blue-green and canary releases', 'Kubernetes NetworkPolicy',
  'Karpenter and cluster autoscaling', 'KEDA event-driven autoscaling', 'GitOps with Argo CD',
  'Pod scheduling: affinity, taints and topology spread', 'Design walkthrough: URL shortener', 'Design walkthrough: LLM inference platform'
];

window.TOPICS = [
/* ================= Edge and networking ================= */
{
  id: 'dns', track: 'edge', title: 'DNS',
  lede: 'DNS turns a name like shop.example.com into an IP address. A resolver walks a chain of servers from the root down, then caches the answer for as long as the record\'s TTL says.',
  points: [
    'Common records: A and AAAA (name to IP), CNAME (name to another name), MX (mail), TXT (verification), NS (who answers for a zone).',
    'TTL is a trade-off. A low TTL makes failover quick but sends more queries; a high TTL is cheap but slow to change.',
    'DNS can route traffic too: weighted, latency-based, geo and failover records (Route 53 does all four).',
    'Inside Kubernetes, CoreDNS answers names like my-svc.my-ns.svc.cluster.local.'
  ],
  interview: 'Before a migration or failover, lower the TTL days in advance. DNS failover is only as fast as the TTL, and some clients cache longer than they should. On AWS, Route 53 health checks plus failover records are the usual answer.',
  quiz: [
    { q: 'Why lower a record\'s TTL before a migration?', a: ['So caches expire quickly and pick up the new IP', 'It makes DNS queries cheaper', 'It encrypts the record'], c: 0, why: 'Resolvers keep an answer until its TTL runs out, so a short TTL means the new address spreads quickly.' },
    { q: 'Which record points one name at another name?', a: ['A', 'CNAME', 'MX'], c: 1, why: 'A CNAME is an alias to another name; an A record holds an IPv4 address.' }
  ],
  scene: {
    h: 230, alt: 'A browser asking a resolver, which asks root, .com and the authoritative server',
    nodes: [
      { id: 'u', label: 'Browser', kind: 'user', x: 55, y: 45 },
      { id: 'r', label: 'Resolver', sub: '1.1.1.1', x: 190, y: 45, w: 100 },
      { id: 'root', label: 'Root', sub: '.', x: 55, y: 180 },
      { id: 'tld', label: 'TLD', sub: '.com', x: 170, y: 180 },
      { id: 'auth', label: 'Authoritative', sub: 'example.com', x: 285, y: 180, w: 104 }
    ],
    links: [['u', 'r'], ['r', 'root'], ['r', 'tld'], ['r', 'auth']],
    steps: [
      { say: 'You type shop.example.com. Nothing in the browser or OS cache, so it asks a recursive resolver.', do: [['go', 'u', 'r', 'shop.example.com?']] },
      { say: 'The resolver starts at a root server. Root doesn\'t know the IP, but knows who runs .com.', do: [['go', 'r', 'root', '?'], ['ret', 'root', 'r', '.com servers']] },
      { say: 'The .com servers point it to the name servers that own example.com.', do: [['go', 'r', 'tld', '?'], ['ret', 'tld', 'r', 'ns1.example']] },
      { say: 'The authoritative server has the real A record: an IP address with a TTL of 300 seconds.', do: [['go', 'r', 'auth', '?'], ['ret', 'auth', 'r', 'A 203.0.113.7'], ['sub', 'r', 'cached 300s']] },
      { say: 'The resolver caches it and answers the browser.', do: [['ret', 'r', 'u', '203.0.113.7']] },
      { say: 'Another lookup within 300 seconds is answered from cache. Root, TLD and authoritative servers aren\'t asked again.', do: [['go', 'u', 'r', 'again?'], ['ret', 'r', 'u', 'from cache'], ['ok', 'r']] }
    ]
  }
},
{
  id: 'cdn', track: 'edge', title: 'CDN',
  lede: 'A content delivery network keeps copies of your files on servers close to users. The first request in a region fetches from your origin; everyone after that is served from the nearby edge.',
  points: [
    'Cuts latency, takes load off the origin and absorbs traffic spikes and many DDoS attacks.',
    'Cache-Control (max-age, s-maxage), ETag and the cache key decide what is stored and for how long.',
    'Invalidation is hard, so put a content hash in file names (app.3f9a.js) and cache them for a year.',
    'On AWS: CloudFront in front of S3 (with origin access control) or an ALB. Signed URLs protect private files.'
  ],
  interview: 'Say what is cacheable and for how long, and name cache hit ratio as the key metric. Watch the cache key: varying on cookies or many headers quietly destroys the hit ratio.',
  quiz: [
    { q: 'Best way to ship a new JavaScript bundle through a CDN?', a: ['Purge the whole CDN on every deploy', 'Put a content hash in the file name', 'Set max-age=0 on everything'], c: 1, why: 'A new name is a new cache entry, so there is nothing to purge and old pages keep working.' },
    { q: 'What does an edge do on a cache miss?', a: ['Returns 404', 'Fetches from the origin, then caches it', 'Redirects the user to the origin'], c: 1, why: 'It pulls once from the origin and serves later requests from its copy.' }
  ],
  scene: {
    h: 230, alt: 'Two users fetching a file through a CDN edge from an origin',
    nodes: [
      { id: 'u1', label: 'User A', kind: 'user', x: 50, y: 50 },
      { id: 'u2', label: 'User B', kind: 'user', x: 50, y: 185 },
      { id: 'e', label: 'Edge', sub: 'empty', x: 175, y: 117, w: 96 },
      { id: 'o', label: 'Origin', sub: 'S3 / app', x: 290, y: 117 }
    ],
    links: [['u1', 'e'], ['u2', 'e'], ['e', 'o']],
    steps: [
      { say: 'User A asks for /app.js. The edge near them doesn\'t have it yet: a cache miss.', do: [['go', 'u1', 'e', 'GET /app.js'], ['sub', 'e', 'miss'], ['bad', 'e']] },
      { say: 'The edge fetches it once from the origin. The origin says Cache-Control: max-age=86400.', do: [['clear', 'e'], ['go', 'e', 'o', 'GET'], ['ret', 'o', 'e', 'app.js'], ['sub', 'e', 'cached 24h']] },
      { say: 'It serves User A and keeps the copy.', do: [['ret', 'e', 'u1', '200']] },
      { say: 'User B, near the same edge, gets a hit. The origin never hears about it.', do: [['go', 'u2', 'e', 'GET /app.js'], ['ret', 'e', 'u2', 'HIT'], ['ok', 'e'], ['dim', 'o']] },
      { say: 'You deploy app.v2.js. A new file name is a new cache entry, so no purge is needed.', do: [['clear', 'o'], ['clear', 'e'], ['go', 'u1', 'e', 'GET app.v2.js'], ['go', 'e', 'o', 'miss'], ['ret', 'o', 'e', 'v2'], ['sub', 'e', 'v1 + v2']] }
    ]
  }
},
{
  id: 'proxy', track: 'edge', title: 'Forward and reverse proxies',
  lede: 'A proxy is a middleman for network requests. The only question is who it works for: a forward proxy acts for clients, a reverse proxy acts for servers.',
  points: [
    'Forward proxy: sits in front of clients. Companies use it to filter, log and cache outbound traffic. Sites see the proxy\'s IP.',
    'Reverse proxy: sits in front of servers. Clients only see it. It ends TLS, picks a backend, caches, compresses and rate limits.',
    'Load balancers and API gateways are specialised reverse proxies. nginx, Envoy, HAProxy and ALB are common.',
    'A sidecar proxy (Envoy in Istio) does both jobs for one pod: outbound and inbound.'
  ],
  interview: 'Lead with who the proxy acts for. Then mention where TLS ends, and that the backend learns the real client IP from X-Forwarded-For (or the PROXY protocol at layer 4).',
  quiz: [
    { q: 'nginx in front of your app servers is a...', a: ['Forward proxy', 'Reverse proxy', 'NAT gateway'], c: 1, why: 'It acts on behalf of the servers, so clients only see nginx.' },
    { q: 'How does a backend learn the real client IP behind a reverse proxy?', a: ['From the X-Forwarded-For header', 'From the TCP source address', 'From a DNS lookup'], c: 0, why: 'The TCP source is the proxy itself; the proxy records the original IP in X-Forwarded-For.' }
  ],
  scene: {
    h: 250, alt: 'A laptop going through a company forward proxy to a site reverse proxy and two app servers',
    nodes: [
      { id: 'z1', label: 'Your company', kind: 'zone', x: 108, y: 55, w: 206, h: 92 },
      { id: 'z2', label: 'Their site', kind: 'zone', x: 226, y: 186, w: 220, h: 118 },
      { id: 'l', label: 'Laptop', kind: 'user', x: 55, y: 62 },
      { id: 'f', label: 'Fwd proxy', sub: 'filters, logs', x: 160, y: 62, w: 88 },
      { id: 'r', label: 'Rev proxy', sub: 'TLS ends', x: 165, y: 195, w: 88 },
      { id: 'a1', label: 'App 1', x: 285, y: 160, w: 70 },
      { id: 'a2', label: 'App 2', x: 285, y: 222, w: 70 }
    ],
    links: [['l', 'f'], ['f', 'r'], ['r', 'a1'], ['r', 'a2']],
    steps: [
      { say: 'A forward proxy sits in front of clients. Your laptop\'s traffic leaves through it, so the company can filter and log.', do: [['go', 'l', 'f', 'GET site.com'], ['pulse', 'f']] },
      { say: 'To the outside world, the request comes from the proxy\'s IP, not your laptop.', do: [['go', 'f', 'r', 'from proxy IP']] },
      { say: 'A reverse proxy sits in front of servers. It ends TLS and picks a backend. Clients never see App 1 or App 2.', do: [['pulse', 'r'], ['go', 'r', 'a1', 'GET /']] },
      { say: 'The reply comes back through both proxies.', do: [['ret', 'a1', 'r', '200'], ['ret', 'r', 'f', '200'], ['ret', 'f', 'l', '200']] },
      { say: 'The next request may go to App 2. The reverse proxy adds X-Forwarded-For so the app still knows who asked.', do: [['go', 'l', 'f', 'GET /img'], ['go', 'f', 'r', 'GET /img'], ['go', 'r', 'a2', 'X-Fwd-For']] }
    ]
  }
},
{
  id: 'load-balancing', track: 'edge', title: 'Load balancing',
  lede: 'A load balancer spreads requests over many servers behind one address, and stops sending traffic to servers that fail their health checks.',
  points: [
    'Layer 4 (TCP/UDP, like NLB) is fast and protocol-agnostic. Layer 7 (HTTP, like ALB) can route by path, host and headers.',
    'Algorithms: round robin, least connections, weighted, and consistent hashing when the same key should hit the same server.',
    'Health checks remove bad servers; connection draining lets in-flight requests finish before a server leaves.',
    'Keep servers stateless so you don\'t need sticky sessions.'
  ],
  interview: 'Expect "what happens when a node dies?": health checks, draining and client retries. Pick L7 when you need path routing or header-based auth, L4 for raw TCP, very high throughput or TLS passthrough.',
  quiz: [
    { q: 'An ALB that sends /api to one group and /img to another works at...', a: ['Layer 4', 'Layer 7', 'Layer 3'], c: 1, why: 'Paths are part of HTTP, which only a layer 7 balancer reads.' },
    { q: 'Requests vary a lot in cost. Which algorithm usually spreads load better?', a: ['Round robin', 'Least connections', 'Random with no health checks'], c: 1, why: 'Least connections sends new work to the server that is least busy right now.' }
  ],
  scene: {
    h: 240, alt: 'A load balancer sending requests to three servers, one of which fails',
    nodes: [
      { id: 'c', label: 'Clients', kind: 'user', x: 50, y: 120 },
      { id: 'lb', label: 'Load bal.', sub: 'round robin', x: 165, y: 120, w: 96 },
      { id: 's1', label: 'Server 1', x: 285, y: 40 },
      { id: 's2', label: 'Server 2', x: 285, y: 120 },
      { id: 's3', label: 'Server 3', x: 285, y: 200 }
    ],
    links: [['c', 'lb'], ['lb', 's1'], ['lb', 's2'], ['lb', 's3']],
    steps: [
      { say: 'Requests arrive at one address. Round robin hands them out in turn: 1, 2, 3.', do: [['go', 'c', 'lb', 'req 1'], ['go', 'lb', 's1', 'req 1'], ['go', 'c', 'lb', 'req 2'], ['go', 'lb', 's2', 'req 2'], ['go', 'c', 'lb', 'req 3'], ['go', 'lb', 's3', 'req 3']] },
      { say: 'Health checks run every few seconds. Server 2 stops answering.', do: [['go', 'lb', 's1', 'ok?'], ['&no', 'lb', 's2', 'ok?'], ['&go', 'lb', 's3', 'ok?'], ['bad', 's2'], ['sub', 's2', 'unhealthy']] },
      { say: 'It\'s taken out of rotation. Traffic now goes only to healthy servers.', do: [['unlink', 'lb', 's2'], ['go', 'c', 'lb', 'req 4'], ['go', 'lb', 's1', 'req 4'], ['go', 'c', 'lb', 'req 5'], ['go', 'lb', 's3', 'req 5']] },
      { say: 'When requests vary in cost, least connections sends new work to whoever is least busy.', do: [['sub', 'lb', 'least conn'], ['sub', 's1', '9 open'], ['sub', 's3', '2 open'], ['go', 'c', 'lb', 'req 6'], ['go', 'lb', 's3', 'req 6']] },
      { say: 'Server 2 passes its checks again and rejoins.', do: [['clear', 's2'], ['sub', 's2', 'healthy'], ['link', 'lb', 's2'], ['go', 'lb', 's2', 'req 7'], ['ok', 's2']] }
    ]
  }
},
{
  id: 'gateway-api', track: 'edge', title: 'API gateways and Kubernetes Gateway API',
  lede: 'An API gateway is the front door for your services: it routes, authenticates, rate limits and splits traffic. In Kubernetes, the Gateway API is the standard way to configure that door, and it replaces Ingress.',
  points: [
    'Roles are split: the platform picks a GatewayClass (which controller), operators run a Gateway (listeners, ports, TLS), app teams own HTTPRoutes.',
    'Header and method matching, traffic weights, mirroring and redirects are built in, not vendor annotations as with Ingress.',
    'Route kinds include HTTPRoute, GRPCRoute, TLSRoute and TCPRoute. ReferenceGrant allows safe cross-namespace references.',
    'The Gateway API Inference Extension adds InferencePool so the gateway can pick the best model server. llm-d builds on it.'
  ],
  interview: 'Compare with Ingress: one resource, features hidden in annotations, one owner. Gateway API splits ownership and makes canaries, header routing and cross-namespace routes first class. On AWS, an API Gateway or ALB plays the same front-door role.',
  quiz: [
    { q: 'Which resource do app teams usually own?', a: ['GatewayClass', 'Gateway', 'HTTPRoute'], c: 2, why: 'App teams attach their own HTTPRoutes to a shared Gateway the platform team runs.' },
    { q: 'How do you send 10% of traffic to a canary with Gateway API?', a: ['backendRefs with weights in an HTTPRoute', 'An annotation on the Service', 'Run the canary as 10% of the pods'], c: 0, why: 'Weights on backendRefs give an exact split that doesn\'t depend on pod counts.' }
  ],
  scene: {
    h: 250, alt: 'A Gateway routing requests by path and weight to three services',
    nodes: [
      { id: 'c', label: 'Client', kind: 'user', x: 50, y: 40 },
      { id: 'gw', label: 'Gateway', sub: ':443 + TLS', x: 170, y: 40 },
      { id: 'gc', label: 'GatewayClass', sub: 'envoy / istio', kind: 'doc', x: 285, y: 40, w: 100 },
      { id: 'rt', label: 'HTTPRoute', sub: '/api, /shop', kind: 'doc', x: 170, y: 125, w: 104 },
      { id: 'v1', label: 'cart v1', kind: 'pod', x: 60, y: 210 },
      { id: 'v2', label: 'cart v2', kind: 'pod', x: 170, y: 210 },
      { id: 'web', label: 'shop', kind: 'pod', x: 280, y: 210 }
    ],
    links: [['c', 'gw'], ['gw', 'v1'], ['gw', 'v2'], ['gw', 'web']],
    steps: [
      { say: 'The platform team installs a GatewayClass (which controller) and a Gateway (the real listener with its TLS cert).', do: [['hot', 'gc', 'gw'], ['pulse', 'gc'], ['pulse', 'gw']] },
      { say: 'App teams attach HTTPRoutes to that Gateway. They change their own routing without touching the shared Gateway.', do: [['hot', 'rt', 'gw'], ['pulse', 'rt']] },
      { say: 'A request for /shop matches the route and goes to the shop service.', do: [['go', 'c', 'gw', 'GET /shop'], ['go', 'gw', 'web', '/shop']] },
      { say: 'Routes can split by weight: 90% of /api to v1, 10% to the v2 canary.', do: [['sub', 'rt', '/api 90 / 10'], ['go', 'c', 'gw', 'GET /api'], ['go', 'gw', 'v1', '90%'], ['&go', 'gw', 'v2', '10%']] },
      { say: 'v2 looks healthy, so the weights move to 0 / 100. Nothing is redeployed.', do: [['sub', 'rt', '/api 0 / 100'], ['ok', 'v2'], ['dim', 'v1'], ['go', 'c', 'gw', 'GET /api'], ['go', 'gw', 'v2', '100%']] }
    ]
  }
},
{
  id: 'rate-limiting', track: 'edge', title: 'Rate limiting',
  lede: 'Rate limiting caps how many requests a client can make, so one noisy user can\'t take down the service. The token bucket is the most common way to do it.',
  points: [
    'Token bucket: a bucket refills at a steady rate and each request spends a token. Short bursts are allowed up to the bucket size.',
    'Others: leaky bucket (smooth output), fixed window (simple, spikes at the edges), sliding window (fairer).',
    'Key the limit by API key, user, tenant or IP. Return 429 Too Many Requests with a Retry-After header.',
    'Across many gateway instances, keep counters in a shared store like Redis, or use Envoy\'s rate limit service or API Gateway usage plans.'
  ],
  interview: 'Ask "limit per what, and enforced where?" Then cover the distributed counter (Redis INCR with EXPIRE, or a Lua script for atomic updates) and what happens if Redis is down: fail open or fail closed.',
  quiz: [
    { q: 'Which algorithm allows short bursts up to a cap?', a: ['Token bucket', 'Leaky bucket', 'A strict FIFO queue'], c: 0, why: 'Saved-up tokens can be spent at once, up to the bucket size.' },
    { q: 'Right HTTP status for a client over its limit?', a: ['403', '429', '503'], c: 1, why: '429 Too Many Requests, ideally with Retry-After.' }
  ],
  scene: {
    h: 200, alt: 'A client spending tokens from a bucket until requests are refused',
    nodes: [
      { id: 'c', label: 'Client', kind: 'user', x: 50, y: 100 },
      { id: 'b', label: 'Bucket', sub: '3 of 3 tokens', x: 170, y: 100, w: 110 },
      { id: 'api', label: 'API', x: 290, y: 100, w: 70 }
    ],
    links: [['c', 'b'], ['b', 'api']],
    steps: [
      { say: 'Each client has a bucket of 3 tokens that refills at 1 token a second. A request spends one.', do: [['go', 'c', 'b', 'req'], ['sub', 'b', '2 of 3 tokens'], ['go', 'b', 'api', 'req']] },
      { say: 'A burst of requests drains the bucket quickly.', do: [['go', 'c', 'b', 'req'], ['sub', 'b', '1 of 3 tokens'], ['go', 'b', 'api', 'req'], ['go', 'c', 'b', 'req'], ['sub', 'b', '0 of 3 tokens'], ['go', 'b', 'api', 'req']] },
      { say: 'The bucket is empty, so the next request is refused with 429 and Retry-After: 1.', do: [['bad', 'b'], ['no', 'c', 'b', 'req'], ['ret', 'b', 'c', '429']] },
      { say: 'A second later one token is back, and a request gets through again.', do: [['clear', 'b'], ['sub', 'b', '1 of 3 tokens'], ['go', 'c', 'b', 'req'], ['sub', 'b', '0 of 3 tokens'], ['go', 'b', 'api', 'req']] },
      { say: 'With many gateway instances, the bucket lives in Redis so every instance sees the same count.', do: [['label', 'b', 'Redis'], ['sub', 'b', 'rate:user42'], ['pulse', 'b']] }
    ]
  }
},
/* ================= Identity and access ================= */
{
  id: 'sessions', track: 'identity', title: 'Sessions and cookies',
  lede: 'With server-side sessions, the server keeps who you are in a store, and your browser holds only a random id in a cookie. Any server can look you up, and logging out kills the session everywhere at once.',
  points: [
    'The cookie carries an opaque id, never user data. Mark it HttpOnly, Secure and SameSite.',
    'Store sessions in Redis, ElastiCache or DynamoDB with a TTL so app servers stay stateless.',
    'Sticky sessions (pinning a user to a server) are a weaker option: the session is lost when that server dies.',
    'Rotate the id at login to stop session fixation, and use SameSite or CSRF tokens against cross-site request forgery.'
  ],
  interview: 'Sessions versus JWT is a classic. Sessions give instant revocation and small cookies but need a lookup per request. JWTs skip the lookup but are hard to revoke. Many real systems use both: short-lived JWTs plus a server-side refresh session.',
  quiz: [
    { q: 'Why keep sessions in Redis instead of in app server memory?', a: ['So any server can serve any user', 'Redis encrypts passwords', 'Memory is slower than Redis'], c: 0, why: 'A shared store keeps app servers stateless and interchangeable.' },
    { q: 'Which cookie flag stops JavaScript from reading the cookie?', a: ['Secure', 'HttpOnly', 'SameSite'], c: 1, why: 'HttpOnly hides the cookie from scripts, which limits damage from XSS.' }
  ],
  scene: {
    h: 230, alt: 'A browser logging in, getting a session cookie, and two app servers looking it up in Redis',
    nodes: [
      { id: 'b', label: 'Browser', sub: 'no cookie', kind: 'user', x: 55, y: 115, w: 92 },
      { id: 'a1', label: 'App 1', x: 175, y: 45 },
      { id: 'a2', label: 'App 2', x: 175, y: 185 },
      { id: 's', label: 'Sessions', sub: 'Redis', kind: 'db', x: 290, y: 115 }
    ],
    links: [['b', 'a1'], ['b', 'a2'], ['a1', 's'], ['a2', 's']],
    steps: [
      { say: 'You log in. App 1 checks the password and saves a session record: id 9f2c belongs to user 42.', do: [['go', 'b', 'a1', 'POST /login'], ['go', 'a1', 's', 'SET 9f2c'], ['sub', 's', '9f2c: user 42']] },
      { say: 'The browser gets only the random id, in an HttpOnly, Secure cookie.', do: [['ret', 'a1', 'b', 'sid=9f2c'], ['sub', 'b', 'sid=9f2c']] },
      { say: 'The next request lands on App 2. It looks the id up in the shared store, so it doesn\'t matter which server you hit.', do: [['go', 'b', 'a2', 'GET + sid'], ['go', 'a2', 's', 'who is 9f2c?'], ['ret', 's', 'a2', 'user 42'], ['ret', 'a2', 'b', '200']] },
      { say: 'Logging out deletes the record. The session is dead everywhere, instantly.', do: [['go', 'b', 'a1', 'logout'], ['go', 'a1', 's', 'DEL 9f2c'], ['sub', 's', 'empty'], ['sub', 'b', 'no session']] },
      { say: 'An old copy of the cookie now gets nothing.', do: [['go', 'b', 'a2', 'GET + 9f2c'], ['go', 'a2', 's', '9f2c?'], ['ret', 's', 'a2', 'not found'], ['ret', 'a2', 'b', '401']] }
    ]
  }
},
{
  id: 'jwt', track: 'identity', title: 'JWT',
  lede: 'A JSON Web Token is a signed note that says who you are and when the note expires. Any service with the issuer\'s public key can check it without calling anyone, which is why JWTs scale well.',
  points: [
    'Three base64url parts: header.payload.signature. It is signed, not encrypted, so never put secrets in the payload.',
    'RS256 or ES256 sign with a private key and verify with a public key from a JWKS URL. HS256 uses one shared secret.',
    'Always check exp, iss, aud and the algorithm. Reject alg "none".',
    'Revocation is the weak spot: keep access tokens short-lived, use refresh tokens, and rotate keys using the kid header.'
  ],
  interview: 'Explain why JWTs scale (verification is local) and what they cost (hard to revoke). Mention the aud claim so a token for one service can\'t be replayed at another, and key rotation through kid and JWKS. Kubernetes ServiceAccount tokens are JWTs too.',
  quiz: [
    { q: 'Can a client read the claims inside a JWT?', a: ['No, it is encrypted', 'Yes, the payload is only base64url', 'Only with the private key'], c: 1, why: 'Signing proves it wasn\'t changed; it doesn\'t hide the content.' },
    { q: 'How does an API verify an RS256 JWT without calling the auth server?', a: ['Checks the signature with the public key', 'Looks the token up in a database', 'Decrypts it with the private key'], c: 0, why: 'The public key (cached from JWKS) is enough to verify the signature.' },
    { q: 'Best way to limit damage from a stolen access token?', a: ['Short expiry plus refresh tokens', 'Make tokens last a month', 'Put the password in the payload'], c: 0, why: 'A stolen token is only useful until it expires.' }
  ],
  scene: {
    h: 240, alt: 'A client getting a signed JWT from an auth server and an API verifying it with a public key',
    nodes: [
      { id: 'c', label: 'Client', sub: 'no token', kind: 'user', x: 55, y: 55, w: 92 },
      { id: 'tok', label: 'JWT', sub: 'hdr.payload.sig', kind: 'doc', x: 60, y: 190, w: 110, hidden: true },
      { id: 'auth', label: 'Auth server', sub: 'private key', x: 200, y: 55, w: 100 },
      { id: 'api', label: 'API', sub: 'public key', x: 200, y: 190, w: 100 },
      { id: 'jwks', label: 'JWKS', sub: 'pub keys', kind: 'doc', x: 305, y: 122, w: 62 }
    ],
    links: [['c', 'auth'], ['c', 'api'], ['api', 'jwks'], ['auth', 'jwks']],
    steps: [
      { say: 'You sign in once. The auth server checks your password.', do: [['go', 'c', 'auth', 'login']] },
      { say: 'It writes a payload (sub: 42, role, exp in 15 min) and signs header.payload with its private key. That signed string is the JWT.', do: [['pulse', 'auth'], ['ret', 'auth', 'c', 'JWT'], ['on', 'tok'], ['sub', 'c', 'has JWT']] },
      { say: 'Every call carries it: Authorization: Bearer <token>.', do: [['go', 'c', 'api', 'Bearer JWT']] },
      { say: 'The API checks the signature with the public key, fetched once from the JWKS URL and cached. No database, no call to the auth server.', do: [['go', 'api', 'jwks', 'kid?'], ['ret', 'jwks', 'api', 'public key'], ['ok', 'api'], ['sub', 'api', 'valid: user 42'], ['ret', 'api', 'c', '200']] },
      { say: 'Someone edits the payload to role=admin. The signature no longer matches, so it\'s rejected.', do: [['clear', 'api'], ['sub', 'tok', 'role=admin?'], ['bad', 'tok'], ['no', 'c', 'api', 'forged JWT'], ['bad', 'api'], ['sub', 'api', '401 bad sig']] },
      { say: 'Tokens expire. A short-lived access token plus a refresh token keeps a stolen token\'s window small.', do: [['clear', 'api'], ['clear', 'tok'], ['sub', 'api', 'public key'], ['sub', 'tok', 'exp passed'], ['no', 'c', 'api', 'old JWT'], ['go', 'c', 'auth', 'refresh'], ['ret', 'auth', 'c', 'new JWT'], ['sub', 'tok', 'fresh 15 min'], ['ok', 'tok']] }
    ]
  }
},
{
  id: 'oauth-oidc', track: 'identity', title: 'OAuth 2.0 and OpenID Connect',
  lede: 'OAuth 2.0 lets an app act for you without ever seeing your password. OpenID Connect adds a standard ID token on top, so the app also learns who you are. "Sign in with Google" is both.',
  points: [
    'Authorization code flow with PKCE for web and mobile apps; never the old implicit flow.',
    'Client credentials flow for service-to-service calls with no user present.',
    'ID token (OIDC) = who the user is. Access token = what the app may do (scopes), sent to APIs. Refresh token = get new access tokens.',
    'Providers: Amazon Cognito, Okta, Auth0, Microsoft Entra, Google. Discovery lives at /.well-known/openid-configuration.'
  ],
  interview: 'Be crisp: OAuth is authorization, OIDC adds authentication. Explain why the code is swapped on a back channel (tokens never pass through the browser URL) and what PKCE prevents (a stolen code being redeemed).',
  quiz: [
    { q: 'Which token tells the app who the user is?', a: ['Access token', 'ID token', 'Refresh token'], c: 1, why: 'The OIDC ID token carries the identity claims for the app itself.' },
    { q: 'Machine-to-machine with no user present uses...', a: ['Authorization code with PKCE', 'Client credentials', 'Implicit flow'], c: 1, why: 'The service authenticates as itself with its own credentials.' }
  ],
  scene: {
    h: 230, alt: 'Authorization code flow between a user, an app, an identity provider and an API',
    nodes: [
      { id: 'u', label: 'You', kind: 'user', x: 50, y: 45 },
      { id: 'app', label: 'App', sub: 'client', x: 170, y: 45 },
      { id: 'idp', label: 'IdP', sub: 'Google, Cognito', x: 285, y: 45, w: 100 },
      { id: 'api', label: 'API', sub: 'your photos', x: 170, y: 185 }
    ],
    links: [['u', 'app'], ['u', 'idp'], ['app', 'idp'], ['app', 'api']],
    steps: [
      { say: 'You tap "Sign in with Google". The app sends you to the identity provider with a PKCE challenge.', do: [['go', 'u', 'app', 'sign in'], ['ret', 'app', 'u', 'redirect'], ['go', 'u', 'idp', '/authorize']] },
      { say: 'You log in and consent on the provider\'s own page. The app never sees your password.', do: [['pulse', 'idp'], ['sub', 'idp', 'login + consent']] },
      { say: 'The provider sends you back to the app with a short-lived authorization code.', do: [['ret', 'idp', 'u', 'code'], ['go', 'u', 'app', 'code']] },
      { say: 'The app\'s backend swaps the code, plus the PKCE verifier, for tokens over a direct back channel.', do: [['go', 'app', 'idp', 'code + verifier'], ['ret', 'idp', 'app', 'ID + access'], ['sub', 'app', 'has tokens']] },
      { say: 'The ID token tells the app who you are. The access token goes to the API to prove what the app may do.', do: [['go', 'app', 'api', 'Bearer access'], ['ok', 'api'], ['ret', 'api', 'app', 'photos']] }
    ]
  }
},
{
  id: 'authorization', track: 'identity', title: 'Authentication vs authorization',
  lede: 'Authentication answers "who are you?". Authorization answers "what may you do?". Keep the decision in one policy engine and enforce it everywhere requests enter.',
  points: [
    'RBAC: permissions attach to roles (viewer, editor). Simple and common.',
    'ABAC: decisions use attributes (team, region, time). ReBAC: relationships, like Google Docs sharing (Zanzibar).',
    'Deny by default, grant least privilege, and log every decision for audit.',
    'Policy engines: OPA/Rego, Cedar and Amazon Verified Permissions. On AWS, IAM policies are identity-based and resource-based.'
  ],
  interview: 'Separate the decision point (policy engine) from enforcement points (gateway, service, database). Use 401 for "not authenticated" and 403 for "authenticated but not allowed".',
  quiz: [
    { q: 'A signed-in user without permission should get...', a: ['401', '403', 'Always 404'], c: 1, why: '401 means we don\'t know who you are; 403 means we do, and the answer is no. (Some APIs return 404 to hide that a resource exists.)' },
    { q: '"Anyone in this folder can edit" fits best with...', a: ['Plain RBAC', 'Relationship-based access (ReBAC)', 'IP allowlists'], c: 1, why: 'Access follows relationships between users and objects.' }
  ],
  scene: {
    h: 230, alt: 'Two users asking an API to delete a document, and a policy engine deciding',
    nodes: [
      { id: 'a', label: 'Alice', sub: 'viewer', kind: 'user', x: 50, y: 50 },
      { id: 'b', label: 'Bob', sub: 'editor', kind: 'user', x: 50, y: 185 },
      { id: 'api', label: 'API', sub: 'enforces', x: 175, y: 117 },
      { id: 'p', label: 'Policy', sub: 'OPA / Cedar', x: 290, y: 117 }
    ],
    links: [['a', 'api'], ['b', 'api'], ['api', 'p']],
    steps: [
      { say: 'Both users are signed in, so authentication is done. Now the question is what each may do.', do: [['pulse', 'a'], ['&pulse', 'b']] },
      { say: 'Alice tries DELETE /doc/7. The API asks the policy engine: may a viewer delete?', do: [['go', 'a', 'api', 'DELETE doc 7'], ['go', 'api', 'p', 'viewer, delete?'], ['ret', 'p', 'api', 'deny']] },
      { say: 'She gets 403 Forbidden: known, but not allowed.', do: [['ret', 'api', 'a', '403'], ['bad', 'a']] },
      { say: 'Bob is an editor. Same check, different answer.', do: [['go', 'b', 'api', 'DELETE doc 7'], ['go', 'api', 'p', 'editor, delete?'], ['ret', 'p', 'api', 'allow'], ['ret', 'api', 'b', '204'], ['ok', 'b']] },
      { say: 'ABAC adds conditions: editors may delete only their own team\'s docs. Change the policy once and every service follows.', do: [['sub', 'p', 'role + team'], ['pulse', 'p']] }
    ]
  }
},
{
  id: 'mtls', track: 'identity', title: 'TLS and mutual TLS',
  lede: 'TLS encrypts traffic and proves the server is who it claims. Mutual TLS makes the client prove itself too, so two services can trust each other without passwords.',
  points: [
    'A certificate authority (CA) signs certificates. Both sides trust the CA, so they can check each other\'s certificate.',
    'Workload identities often live in the certificate\'s SAN as a SPIFFE ID, for example spiffe://cluster.local/ns/shop/sa/cart.',
    'Short-lived certificates with automatic rotation (Istio, cert-manager, SPIRE) are what make mTLS workable at scale.',
    'mTLS proves who is calling. Pair it with authorization policies to decide what they may call.'
  ],
  interview: 'mTLS is the base of zero-trust networking between services. The hard part is issuing and rotating thousands of certs, which is why meshes automate it.',
  quiz: [
    { q: 'What does mTLS add over normal TLS?', a: ['Encryption', 'The client also proves its identity', 'Faster handshakes'], c: 1, why: 'Normal TLS already encrypts and proves the server; mTLS adds the client certificate.' },
    { q: 'In Istio, what identity is in a workload certificate?', a: ['The pod IP', 'A SPIFFE ID based on its ServiceAccount', 'The node name'], c: 1, why: 'Identity follows the ServiceAccount, not the IP, which changes all the time.' }
  ],
  scene: {
    h: 240, alt: 'Two services exchanging certificates signed by a shared CA, and an unknown pod being refused',
    nodes: [
      { id: 'ca', label: 'CA', sub: 'trust root', kind: 'doc', x: 170, y: 40, w: 90 },
      { id: 'x', label: 'Unknown pod', sub: 'no cert', x: 170, y: 125, w: 104, hidden: true },
      { id: 'a', label: 'Service A', sub: 'cert A', x: 55, y: 205, w: 96 },
      { id: 'b', label: 'Service B', sub: 'cert B', x: 285, y: 205, w: 96 }
    ],
    links: [['ca', 'a'], ['ca', 'b'], ['a', 'b']],
    steps: [
      { say: 'A certificate authority signs a certificate for each service. Both services trust that CA.', do: [['go', 'ca', 'a', 'cert A'], ['&go', 'ca', 'b', 'cert B']] },
      { say: 'Normal TLS: A says hello, B sends its certificate, and A checks it against the CA. Now A knows it\'s really B.', do: [['go', 'a', 'b', 'hello'], ['ret', 'b', 'a', 'cert B'], ['sub', 'a', 'B verified']] },
      { say: 'Mutual TLS: B asks for A\'s certificate too, and checks it. Now B knows it\'s really A.', do: [['go', 'a', 'b', 'cert A'], ['sub', 'b', 'A verified']] },
      { say: 'They agree on session keys. Everything after that is encrypted, and both identities are proven.', do: [['hot', 'a', 'b'], ['ok', 'a'], ['ok', 'b'], ['go', 'a', 'b', 'encrypted'], ['ret', 'b', 'a', 'encrypted']] },
      { say: 'A caller with no valid certificate can\'t finish the handshake.', do: [['on', 'x'], ['no', 'x', 'b', 'hello'], ['bad', 'x']] }
    ]
  }
},
/* ================= Data ================= */
{
  id: 'caching', track: 'data', title: 'Caching',
  lede: 'A cache keeps hot data in fast memory so most reads skip the database. The hard part isn\'t storing data, it\'s knowing when it\'s stale.',
  points: [
    'Cache-aside (lazy loading) is the default: read cache, on a miss read the database and fill the cache.',
    'Also read-through, write-through (write both at once) and write-behind (write cache now, database later).',
    'Expire with TTLs and evict with LRU or LFU. Delete keys on update rather than rewriting them.',
    'Watch for stampedes when a hot key expires: use locks or request coalescing, and add jitter to TTLs.'
  ],
  interview: 'Always say how data gets invalidated and how much staleness the product can accept. Name the hit ratio and stampede protection. On AWS: ElastiCache (Redis or Memcached), DAX for DynamoDB, CloudFront at the edge.',
  quiz: [
    { q: 'Many requests miss the same expired key at once and hammer the database. This is a...', a: ['Cache stampede', 'Split brain', 'Deadlock'], c: 0, why: 'Also called a thundering herd. One request should rebuild the key while the others wait.' },
    { q: 'Why delete the key on update instead of writing the new value?', a: ['Avoids racing writes leaving a stale value', 'Redis requires it', 'It only saves memory'], c: 0, why: 'Two concurrent writers can set values out of order; a delete forces a fresh read.' }
  ],
  scene: {
    h: 230, alt: 'An app reading through a cache to a database',
    nodes: [
      { id: 'app', label: 'App', x: 55, y: 115, w: 76 },
      { id: 'c', label: 'Cache', sub: 'Redis, empty', x: 200, y: 45, w: 110 },
      { id: 'db', label: 'Database', sub: '~10 ms', kind: 'db', x: 200, y: 185, w: 96 }
    ],
    links: [['app', 'c'], ['app', 'db']],
    steps: [
      { say: 'Cache-aside: the app asks the cache first. The first time, it\'s a miss.', do: [['go', 'app', 'c', 'GET user:42'], ['ret', 'c', 'app', 'miss']] },
      { say: 'So it reads the database, which is much slower.', do: [['go', 'app', 'db', 'SELECT'], ['ret', 'db', 'app', 'row']] },
      { say: 'Then it saves the result in the cache with a TTL.', do: [['go', 'app', 'c', 'SET ttl 60s'], ['sub', 'c', 'user:42, 60s']] },
      { say: 'The next read is a hit in well under a millisecond. The database never sees it.', do: [['go', 'app', 'c', 'GET user:42'], ['ret', 'c', 'app', 'HIT'], ['ok', 'c'], ['dim', 'db']] },
      { say: 'On an update, write the database, then delete the key so the next read loads fresh data.', do: [['clear', 'c'], ['clear', 'db'], ['go', 'app', 'db', 'UPDATE'], ['go', 'app', 'c', 'DEL user:42'], ['sub', 'c', 'Redis, empty']] }
    ]
  }
},
{
  id: 'indexes', track: 'data', title: 'Database indexes',
  lede: 'An index is a sorted structure that lets the database jump to the rows it needs instead of reading the whole table. Reads get much faster; every write gets a little slower.',
  points: [
    'B-tree indexes serve equality and range queries. Hash indexes serve equality only.',
    'Composite index column order matters: (last_name, first_name) helps queries on last_name, not on first_name alone.',
    'A covering index holds every column a query needs, so the table isn\'t touched at all.',
    'Use EXPLAIN to see the plan. In DynamoDB, key design and GSIs play the same role.'
  ],
  interview: 'Start from access patterns, then pick indexes that serve them. Mention composite ordering, write cost and that DynamoDB makes you design keys around your queries up front.',
  quiz: [
    { q: 'Index on (last_name, first_name). Which query can use it?', a: ['WHERE first_name = \'Ana\'', 'WHERE last_name = \'Lee\'', 'Neither'], c: 1, why: 'B-tree composite indexes are used from the leftmost column.' },
    { q: 'Main cost of adding many indexes?', a: ['Slower writes and more storage', 'Slower reads', 'Data loss'], c: 0, why: 'Every insert and update must change each index too.' }
  ],
  scene: {
    h: 260, alt: 'A query scanning a whole table versus walking a B-tree to one row',
    nodes: [
      { id: 'q', label: 'Query', sub: 'email = nina@…', kind: 'user', x: 170, y: 30, w: 150 },
      { id: 't', label: 'Table', sub: '1M rows', kind: 'db', x: 55, y: 220 },
      { id: 'root', label: 'Root', sub: 'a–m | n–z', x: 200, y: 100 },
      { id: 'l', label: 'a–m', x: 145, y: 165, w: 70 },
      { id: 'r', label: 'n–z', x: 265, y: 165, w: 70 },
      { id: 'leaf', label: 'Leaf', sub: 'row 8812', x: 265, y: 225, w: 90 }
    ],
    links: [['q', 't'], ['q', 'root'], ['root', 'l'], ['root', 'r'], ['r', 'leaf']],
    steps: [
      { say: 'No index: the database reads every row to find one email. That\'s a full table scan.', do: [['go', 'q', 't', 'scan all'], ['sub', 't', 'read 1M rows'], ['bad', 't']] },
      { say: 'With a B-tree index on email, it starts at the root and picks a branch.', do: [['dim', 't'], ['go', 'q', 'root', 'nina@']] },
      { say: 'n comes after m, so it follows the right branch, then down to a leaf page.', do: [['go', 'root', 'r', 'n–z'], ['go', 'r', 'leaf', 'nina@']] },
      { say: 'The leaf points straight at the row: about 3 page reads instead of a million.', do: [['ok', 'leaf'], ['ret', 'leaf', 'q', 'row 8812']] },
      { say: 'The cost: every insert and update must also update this tree.', do: [['sub', 'q', 'fast reads, slower writes'], ['pulse', 'root']] }
    ]
  }
},
{
  id: 'replication', track: 'data', title: 'Replication',
  lede: 'Replication keeps copies of the same data on several machines, for safety and to spread reads. The usual setup is one primary that takes writes and replicas that follow it.',
  points: [
    'Leader-follower is the common model. Multi-leader and leaderless (Dynamo-style quorums, W + R > N) trade simplicity for availability.',
    'Async replication is fast but can lose the last writes on failover. Sync waits for a replica and adds latency.',
    'Replica lag means a read right after a write can be stale. Read-your-writes: send that user\'s reads to the primary for a moment.',
    'AWS: RDS Multi-AZ is a synchronous standby for failover; read replicas are asynchronous and scale reads. Aurora shares storage across replicas.'
  ],
  interview: 'Keep high availability (a standby you fail over to) separate from read scaling (replicas you read from). Bring up lag and read-your-writes before the interviewer does.',
  quiz: [
    { q: 'RDS Multi-AZ standby is mainly for...', a: ['Read scaling', 'High availability and failover', 'Sharding'], c: 1, why: 'The standby takes over if the primary fails; you don\'t read from it.' },
    { q: 'A user updates their profile and then sees the old one. Likely cause?', a: ['A read from a lagging async replica', 'A missing index', 'DNS TTL'], c: 0, why: 'Their read hit a replica that hadn\'t applied the write yet.' }
  ],
  scene: {
    h: 240, alt: 'An app writing to a primary that streams changes to two replicas, then failing over',
    nodes: [
      { id: 'app', label: 'App', x: 50, y: 115, w: 70 },
      { id: 'p', label: 'Primary', sub: 'writes', kind: 'db', x: 185, y: 45 },
      { id: 'r1', label: 'Replica 1', kind: 'db', x: 140, y: 195 },
      { id: 'r2', label: 'Replica 2', kind: 'db', x: 270, y: 195 }
    ],
    links: [['app', 'p'], ['app', 'r1'], ['app', 'r2'], ['p', 'r1'], ['p', 'r2']],
    steps: [
      { say: 'All writes go to the primary.', do: [['go', 'app', 'p', 'INSERT order']] },
      { say: 'It streams its change log to both replicas, which apply the same changes.', do: [['go', 'p', 'r1', 'log'], ['&go', 'p', 'r2', 'log'], ['sub', 'r1', 'in sync'], ['sub', 'r2', 'in sync']] },
      { say: 'Reads can go to replicas to spread load. But Replica 2 is 200 ms behind, so a read right after a write returns old data.', do: [['go', 'app', 'p', 'UPDATE name'], ['sub', 'r2', 'lag 200 ms'], ['go', 'app', 'r2', 'SELECT'], ['ret', 'r2', 'app', 'old name']] },
      { say: 'The primary dies.', do: [['bad', 'p'], ['sub', 'p', 'down'], ['no', 'app', 'p', 'INSERT']] },
      { say: 'Replica 1 is promoted and the app\'s endpoint now points to it. With async replication, the last few writes may be lost.', do: [['label', 'r1', 'Primary'], ['sub', 'r1', 'promoted'], ['ok', 'r1'], ['unlink', 'p', 'r2'], ['link', 'r1', 'r2'], ['go', 'app', 'r1', 'INSERT'], ['go', 'r1', 'r2', 'log']] }
    ]
  }
},
{
  id: 'sharding', track: 'data', title: 'Sharding and partitioning',
  lede: 'Sharding splits one big dataset across several databases by a shard key. Each shard holds part of the data and takes part of the load.',
  points: [
    'Choose a key with many values, even spread, and that matches your queries (all of a user\'s orders together).',
    'Hash sharding spreads evenly; range sharding keeps ranges together but can create hot spots.',
    'Cross-shard joins and transactions are slow and complicated, so design to avoid them.',
    'Consistent hashing places shards on a ring so adding one moves only about 1/N of the keys. DynamoDB partitions, Vitess, Citus and MongoDB all shard.'
  ],
  interview: 'Pick the key from the access pattern, then call out hot partitions (a celebrity user) and how you would reshard. Say "consistent hashing" when adding nodes comes up.',
  quiz: [
    { q: 'Biggest risk of sharding by country?', a: ['Uneven, hot shards', 'Too many shards', 'Indexes stop working'], c: 0, why: 'A few countries hold most users, so their shards get most of the load.' },
    { q: 'Consistent hashing helps by...', a: ['Moving only a fraction of keys when shards change', 'Encrypting keys', 'Removing the need for replicas'], c: 0, why: 'With modulo, changing N moves most keys; on a ring only the neighbours\' keys move.' }
  ],
  scene: {
    h: 230, alt: 'A router hashing user ids to shards, a hot shard, and a new shard being added',
    nodes: [
      { id: 'r', label: 'Router', sub: 'hash(user) % 3', x: 170, y: 45, w: 130 },
      { id: 's0', label: 'Shard 0', kind: 'db', x: 45, y: 180, w: 72 },
      { id: 's1', label: 'Shard 1', kind: 'db', x: 130, y: 180, w: 72 },
      { id: 's2', label: 'Shard 2', kind: 'db', x: 215, y: 180, w: 72 },
      { id: 's3', label: 'Shard 3', kind: 'db', x: 300, y: 180, w: 72, hidden: true }
    ],
    links: [['r', 's0'], ['r', 's1'], ['r', 's2']],
    steps: [
      { say: 'One database is too big. Split the rows across three shards, using user_id as the shard key.', do: [['pulse', 'r']] },
      { say: 'hash(42) % 3 = 0, so user 42 always lives on shard 0.', do: [['go', 'r', 's0', 'user 42']] },
      { say: 'Other users land on other shards. Each holds about a third of the data and load.', do: [['go', 'r', 's2', 'user 7'], ['&go', 'r', 's1', 'user 19']] },
      { say: 'A celebrity on shard 1 gets huge traffic: a hot shard. Pick keys that spread load, or split hot keys.', do: [['bad', 's1'], ['sub', 's1', 'hot'], ['go', 'r', 's1', 'fan'], ['&go', 'r', 's1', 'fan'], ['go', 'r', 's1', 'fan']] },
      { say: 'Adding a fourth shard with % 4 would move most keys. Consistent hashing moves only about a quarter.', do: [['clear', 's1'], ['sub', 's1', ''], ['sub', 'r', 'hash ring'], ['on', 's3'], ['link', 'r', 's3'], ['go', 's2', 's3', '~1/4 keys']] }
    ]
  }
},
{
  id: 'cap', track: 'data', title: 'Consistency and CAP',
  lede: 'When the network between replicas breaks, a system must choose: refuse requests to stay correct (consistency) or keep answering with possibly old data (availability).',
  points: [
    'CAP: during a partition you pick C or A. Partitions happen on real networks, so P isn\'t really optional.',
    'PACELC adds the everyday trade-off: even with no partition, stronger consistency costs latency.',
    'Levels: strong, read-your-writes, monotonic reads, eventual.',
    'Examples: etcd and Spanner choose consistency; DynamoDB reads are eventually consistent by default with a strongly consistent option; Cassandra is tunable.'
  ],
  interview: 'Don\'t recite CAP; tie it to the product. A bank balance wants consistency, a like counter is fine with eventual. Mention quorums and PACELC.',
  quiz: [
    { q: 'During a partition, an AP system will...', a: ['Answer with possibly stale data', 'Refuse all requests', 'Lose all data'], c: 0, why: 'It stays available and reconciles once the network heals.' },
    { q: 'etcd, the Kubernetes data store, favors...', a: ['Availability', 'Consistency through Raft quorums', 'Neither'], c: 1, why: 'Without a majority it stops accepting writes rather than diverge.' }
  ],
  scene: {
    h: 240, alt: 'Two replicas losing their link and choosing between refusing reads or serving stale data',
    nodes: [
      { id: 'ca', label: 'Client A', kind: 'user', x: 55, y: 50, w: 88 },
      { id: 'cb', label: 'Client B', kind: 'user', x: 55, y: 190, w: 88 },
      { id: 'n1', label: 'Node 1', sub: 'x = 1', kind: 'db', x: 220, y: 50 },
      { id: 'n2', label: 'Node 2', sub: 'x = 1', kind: 'db', x: 220, y: 190, w: 110 },
      { id: 'cut', label: 'partition', kind: 'tag', x: 290, y: 120, w: 90, hidden: true }
    ],
    links: [['ca', 'n1'], ['cb', 'n2'], ['n1', 'n2']],
    steps: [
      { say: 'Two replicas stay in sync. A write to Node 1 is copied to Node 2.', do: [['go', 'ca', 'n1', 'x = 2'], ['sub', 'n1', 'x = 2'], ['go', 'n1', 'n2', 'x = 2'], ['sub', 'n2', 'x = 2']] },
      { say: 'The network between them breaks: a partition.', do: [['unlink', 'n1', 'n2'], ['on', 'cut']] },
      { say: 'Client A writes x = 3 to Node 1. Node 2 can\'t hear about it.', do: [['go', 'ca', 'n1', 'x = 3'], ['sub', 'n1', 'x = 3'], ['no', 'n1', 'n2', 'sync']] },
      { say: 'Client B reads from Node 2. Choosing consistency (CP), it refuses until the link heals.', do: [['go', 'cb', 'n2', 'read x'], ['bad', 'n2'], ['sub', 'n2', 'CP: refuse'], ['ret', 'n2', 'cb', 'error']] },
      { say: 'Choosing availability (AP), it answers with the old value and reconciles later.', do: [['clear', 'n2'], ['sub', 'n2', 'AP: x = 2'], ['go', 'cb', 'n2', 'read x'], ['ret', 'n2', 'cb', 'x = 2 (old)']] },
      { say: 'The link heals and the replicas converge on x = 3.', do: [['off', 'cut'], ['link', 'n1', 'n2'], ['go', 'n1', 'n2', 'x = 3'], ['sub', 'n2', 'x = 3'], ['ok', 'n1'], ['ok', 'n2']] }
    ]
  }
},
{
  id: 'queues', track: 'data', title: 'Message queues and streams',
  lede: 'A queue lets one part of a system hand off work and move on. Producers drop messages; consumers pull them at their own pace, so spikes become a longer queue instead of a slower site.',
  points: [
    'Delivery is usually at-least-once, so consumers must be idempotent (doing a message twice changes nothing).',
    'Queue (SQS): each message goes to one consumer and is deleted after an ack. A visibility timeout brings back unacked messages.',
    'Stream (Kafka, Kinesis): an ordered, replayable log split into partitions; consumer groups each read every event. Pub/sub (SNS) fans out.',
    'Dead-letter queues hold messages that keep failing. FIFO queues and per-key partitions give ordering.'
  ],
  interview: 'Say "at-least-once plus idempotent consumers" early. Know when to pick SQS, SNS or Kafka/Kinesis, and how ordering works (per partition key).',
  quiz: [
    { q: 'A message may be delivered twice. How do you stay correct?', a: ['Make processing idempotent', 'Use bigger workers', 'Turn off retries'], c: 0, why: 'For example, record processed message ids or use idempotency keys.' },
    { q: 'Several services each need every event, and you want to replay history. Use...', a: ['An SQS standard queue', 'A Kafka or Kinesis stream', 'A cron job'], c: 1, why: 'A log keeps events for a retention period and each consumer group tracks its own position.' }
  ],
  scene: {
    h: 240, alt: 'A producer putting orders on a queue, two workers, a crash, a retry and a dead-letter queue',
    nodes: [
      { id: 'p', label: 'Checkout', sub: 'producer', x: 55, y: 55 },
      { id: 'q', label: 'Queue', sub: 'empty', x: 175, y: 55 },
      { id: 'w1', label: 'Worker 1', x: 290, y: 45 },
      { id: 'w2', label: 'Worker 2', x: 290, y: 135 },
      { id: 'dlq', label: 'Dead letters', sub: 'DLQ', x: 175, y: 205, w: 104 }
    ],
    links: [['p', 'q'], ['q', 'w1'], ['q', 'w2'], ['q', 'dlq']],
    steps: [
      { say: 'Checkout drops two order messages and answers the user right away. Emails and invoices happen later.', do: [['go', 'p', 'q', 'order 1'], ['go', 'p', 'q', 'order 2'], ['sub', 'q', '2 waiting']] },
      { say: 'Workers pull messages at their own pace.', do: [['go', 'q', 'w1', 'order 1'], ['&go', 'q', 'w2', 'order 2'], ['sub', 'q', '2 in flight']] },
      { say: 'Worker 1 finishes and acks, so order 1 is deleted.', do: [['ret', 'w1', 'q', 'ack'], ['ok', 'w1'], ['sub', 'q', '1 in flight']] },
      { say: 'Worker 2 crashes mid-job. No ack, so after the visibility timeout order 2 reappears and Worker 1 retries it.', do: [['clear', 'w1'], ['bad', 'w2'], ['wait', 600], ['sub', 'q', 'order 2 back'], ['go', 'q', 'w1', 'order 2']] },
      { say: 'Order 2 has bad data and keeps failing. After 3 tries it moves to the dead-letter queue for a person to look at.', do: [['no', 'w1', 'q', 'fail'], ['go', 'q', 'dlq', 'order 2'], ['sub', 'dlq', '1 message'], ['sub', 'q', 'empty']] }
    ]
  }
},
/* ================= Scaling and reliability ================= */
{
  id: 'scaling', track: 'scale', title: 'Vertical and horizontal scaling',
  lede: 'Vertical scaling means a bigger machine; horizontal scaling means more machines. Horizontal goes further and survives failures, but only if the servers keep no state of their own.',
  points: [
    'Scale up: simple, no code changes, but there is a ceiling and one point of failure.',
    'Scale out: many small servers behind a load balancer. Sessions, uploads and caches move to shared stores.',
    'The bottleneck moves: after the app tier, it\'s usually the database (replicas, caching, sharding).',
    'Do quick math: 10 million requests a day is about 115 a second on average, and peaks are often several times that.'
  ],
  interview: 'State assumptions with numbers (daily users, requests per second, data size), find the bottleneck, then scale that tier. Mention Auto Scaling Groups or HPA for the stateless tier.',
  quiz: [
    { q: 'What must be true to scale an app tier horizontally?', a: ['Servers are stateless', 'Servers have 64 cores', 'There is only one database'], c: 0, why: 'Any server must be able to handle any request.' },
    { q: '100 million requests a day is about how many per second on average?', a: ['About 1,200', 'About 12,000', 'About 120'], c: 0, why: '100,000,000 / 86,400 seconds is about 1,157.' }
  ],
  scene: {
    h: 240, alt: 'One big server replaced by three small servers behind a load balancer',
    nodes: [
      { id: 'u', label: 'Users', kind: 'user', x: 50, y: 45 },
      { id: 'big', label: 'Big server', sub: '64 cores', x: 200, y: 130, w: 140, h: 70 },
      { id: 'lb', label: 'Load bal.', x: 200, y: 45, hidden: true },
      { id: 's1', label: 'Small 1', x: 80, y: 190, w: 80, hidden: true },
      { id: 's2', label: 'Small 2', x: 200, y: 190, w: 80, hidden: true },
      { id: 's3', label: 'Small 3', x: 300, y: 190, w: 76, hidden: true }
    ],
    links: [['u', 'big']],
    steps: [
      { say: 'Vertical scaling: move to a bigger machine. Easy, and no code changes.', do: [['go', 'u', 'big', 'traffic'], ['pulse', 'big']] },
      { say: 'But there is a biggest machine, it\'s one point of failure, and resizing it means downtime.', do: [['bad', 'big'], ['sub', 'big', 'ceiling, 1 box']] },
      { say: 'Horizontal scaling: several small servers behind a load balancer.', do: [['off', 'big'], ['unlink', 'u', 'big'], ['on', 'lb'], ['on', 's1'], ['on', 's2'], ['on', 's3'], ['link', 'u', 'lb'], ['link', 'lb', 's1'], ['link', 'lb', 's2'], ['link', 'lb', 's3'], ['go', 'u', 'lb', 'traffic'], ['go', 'lb', 's1', 'req'], ['&go', 'lb', 's2', 'req'], ['&go', 'lb', 's3', 'req']] },
      { say: 'It only works if servers are stateless: sessions and files live in shared stores, so any server can take any request.', do: [['sub', 's1', 'stateless'], ['sub', 's2', 'stateless'], ['sub', 's3', 'stateless']] },
      { say: 'Lose one server and the others carry on. Add more as traffic grows.', do: [['bad', 's2'], ['unlink', 'lb', 's2'], ['go', 'lb', 's1', 'req'], ['&go', 'lb', 's3', 'req']] }
    ]
  }
},
{
  id: 'capacity-math', track: 'scale', title: 'Load scaling math',
  lede: 'Three small formulas size almost any service: requests per second from daily traffic, Little\'s law for how many requests are in flight, and replicas from peak load per pod. Then add headroom for failures.',
  points: [
    'Measure requests per second per pod with a load test at your latency target, not at the point it falls over.',
    'Run pods at 60 to 70% of that so spikes don\'t queue. Latency climbs steeply as utilization nears 100%.',
    'Little\'s law also sizes pools: a connection pool needs at least RPS × the downstream call\'s latency.',
    'For LLM serving swap requests for tokens: replicas = peak tokens per second ÷ tokens per second per replica.'
  ],
  formulas: [
    { f: 'RPS ≈ requests per day ÷ 86,400', ex: '10M a day ≈ 115 RPS on average. Peak is often 3 to 5 times that.' },
    { f: 'In flight = RPS × latency (Little\'s law)', ex: '500 RPS × 0.2 s = 100 requests at once.' },
    { f: 'Pods = peak RPS ÷ (RPS per pod × utilization)', ex: '460 ÷ (60 × 0.7) ≈ 11 → round up to 12.' },
    { f: 'Survive losing 1 of Z zones: pods × Z ÷ (Z − 1)', ex: '12 × 3 ÷ 2 = 18 pods across 3 zones.' },
    { f: 'Nodes = pods ÷ pods per node, + 1 spare', ex: '18 ÷ 6 = 3, plus 1 for upgrades = 4 nodes.' }
  ],
  calc: {
    inputs: [
      { k: 'daily', label: 'Requests a day (millions)', v: 10 },
      { k: 'peak', label: 'Peak ÷ average', v: 4 },
      { k: 'lat', label: 'Latency (ms)', v: 200 },
      { k: 'pod', label: 'RPS one pod handles', v: 60 },
      { k: 'util', label: 'Target utilization (%)', v: 70 },
      { k: 'zones', label: 'Zones', v: 3 },
      { k: 'ppn', label: 'Pods per node', v: 6 }
    ],
    run: v => {
      const avg = v.daily * 1e6 / 86400, pk = avg * v.peak;
      const base = Math.ceil(pk / (v.pod * v.util / 100));
      const z = v.zones > 1 ? Math.ceil(base * v.zones / (v.zones - 1)) : base;
      return [['Average RPS', fmt(avg, 0)], ['Peak RPS', fmt(pk, 0)], ['In flight at peak', fmt(pk * v.lat / 1000, 0)],
        ['Pods for peak', fmt(base, 0)], ['Pods with a zone down', fmt(z, 0), 1], ['Nodes (with 1 spare)', fmt(Math.ceil(z / v.ppn) + 1, 0), 1]];
    }
  },
  interview: 'Say the numbers out loud, round up at every step and add headroom. Explain why you target 60 to 70% utilization (queueing delay grows fast near 100%) and how you survive losing a zone. Then name the autoscaler that keeps this true as traffic changes.',
  quiz: [
    { q: '200 RPS at 0.5 s latency means how many requests in flight?', a: ['100', '400', '0.4'], c: 0, why: 'Little\'s law: 200 × 0.5 = 100.' },
    { q: 'Peak 900 RPS, one pod handles 100 RPS, target 75% utilization. How many pods?', a: ['9', '12', '15'], c: 1, why: '900 ÷ (100 × 0.75) = 12.' },
    { q: 'You run 12 pods over 3 zones and must survive losing one zone. How many pods?', a: ['12', '16', '18'], c: 2, why: 'The other 2 zones must carry everything: 12 × 3 ÷ 2 = 18.' }
  ],
  scene: {
    h: 270, alt: 'Daily traffic turned into peak requests per second, then into pods and zones',
    nodes: [
      { id: 't', label: 'Traffic', sub: '10M req / day', kind: 'user', x: 65, y: 40, w: 120 },
      { id: 'm', label: 'Math', sub: '?', x: 245, y: 40, w: 170 },
      ...[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17].map(i => ({ id: 'p' + i, label: 'pod', kind: 'pod', x: 37 + (i % 6) * 53, y: 125 + Math.floor(i / 6) * 52, w: 46, h: 38, hidden: true }))
    ],
    links: [['t', 'm']],
    steps: [
      { say: 'Start from daily traffic: 10 million requests ÷ 86,400 seconds ≈ 115 requests per second on average.', do: [['go', 't', 'm', '10M ÷ 86,400'], ['sub', 'm', '≈ 115 RPS average']] },
      { say: 'Traffic isn\'t flat. Plan for the peak, often 3 to 5 times the average. Call it 460 RPS.', do: [['sub', 't', '460 RPS peak'], ['pulse', 't'], ['sub', 'm', 'peak ≈ 460 RPS']] },
      { say: 'Little\'s law: in flight = 460 RPS × 0.2 s ≈ 92 requests at once. That sizes connection pools and concurrency limits.', do: [['sub', 'm', '≈ 92 in flight'], ['pulse', 'm']] },
      { say: 'A load test shows one pod handles 60 RPS at good latency. Run at 70%: 460 ÷ (60 × 0.7) ≈ 11, round up to 12 pods.', do: [['sub', 'm', '12 pods'], ...[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map(i => ['on', 'p' + i]), ['go', 't', 'p2', 'req'], ['&go', 't', 'p7', 'req'], ['&go', 't', 'p10', 'req']] },
      { say: 'To survive losing one of three zones, the other two must carry it all: 12 × 3 ÷ 2 = 18 pods.', do: [['sub', 'm', '18 pods, 3 zones'], ...[12, 13, 14, 15, 16, 17].map(i => ['on', 'p' + i]), ...[12, 13, 14, 15, 16, 17].map(i => ['hl', 'p' + i])] },
      { say: 'Pods to nodes: 6 pods fit on a node, so 3 nodes, plus 1 spare for upgrades = 4.', do: [['sub', 'm', '3 + 1 = 4 nodes'], ['ok', 'm']] }
    ]
  }
},
{
  id: 'hpa', track: 'scale', title: 'Autoscaling with HPA',
  lede: 'The Horizontal Pod Autoscaler watches a metric such as CPU and changes a Deployment\'s replica count to keep it near a target.',
  points: [
    'Formula: desired = ceil(current replicas × current metric / target). 2 pods at 90% with a 50% target becomes 4.',
    'Pods need resource requests, because CPU percent is measured against them.',
    'Custom and external metrics (queue depth, requests per second) come through KEDA or the Prometheus adapter.',
    'If new pods can\'t fit, the Cluster Autoscaler or Karpenter adds nodes. Scale-down waits out a stabilization window (5 minutes by default).'
  ],
  interview: 'Explain the chain: HPA adds pods, pods go Pending, Karpenter adds nodes. Mention cold starts. For GPU inference, scale on queue depth or KV cache use rather than CPU, and keep some warm capacity.',
  quiz: [
    { q: '4 pods at 80% CPU with a 40% target. HPA wants...', a: ['8 pods', '4 pods', '2 pods'], c: 0, why: 'ceil(4 × 80 / 40) = 8.' },
    { q: 'New pods are Pending because no node has room. What adds nodes?', a: ['HPA', 'Cluster Autoscaler or Karpenter', 'A ConfigMap'], c: 1, why: 'HPA only changes pod counts; node autoscalers add machines.' }
  ],
  scene: {
    h: 230, alt: 'Metrics flowing to an HPA, which raises the replica count and new pods appear',
    nodes: [
      { id: 'ms', label: 'Metrics', sub: 'every 15s', x: 55, y: 45 },
      { id: 'hpa', label: 'HPA', sub: 'target 50%', x: 170, y: 45 },
      { id: 'dep', label: 'Deployment', sub: 'replicas: 2', kind: 'doc', x: 285, y: 45, w: 100 },
      { id: 'p1', label: 'pod', sub: '40%', kind: 'pod', x: 42, y: 180, w: 58 },
      { id: 'p2', label: 'pod', sub: '45%', kind: 'pod', x: 106, y: 180, w: 58 },
      { id: 'p3', label: 'pod', sub: 'new', kind: 'pod', x: 170, y: 180, w: 58, hidden: true },
      { id: 'p4', label: 'pod', sub: 'new', kind: 'pod', x: 234, y: 180, w: 58, hidden: true },
      { id: 'p5', label: 'pod', sub: 'new', kind: 'pod', x: 298, y: 180, w: 58, hidden: true }
    ],
    links: [['ms', 'hpa'], ['hpa', 'dep']],
    steps: [
      { say: 'Two pods serve traffic. The metrics server samples their CPU.', do: [['go', 'p1', 'ms', 'cpu'], ['&go', 'p2', 'ms', 'cpu'], ['go', 'ms', 'hpa', 'avg 42%']] },
      { say: 'Traffic doubles, and CPU climbs to 90% of each pod\'s request.', do: [['sub', 'p1', '90%'], ['sub', 'p2', '90%'], ['bad', 'p1'], ['bad', 'p2'], ['go', 'p1', 'ms', 'cpu'], ['&go', 'p2', 'ms', 'cpu'], ['go', 'ms', 'hpa', 'avg 90%']] },
      { say: 'HPA does the math: ceil(2 × 90 / 50) = 4. It sets replicas to 4.', do: [['pulse', 'hpa'], ['go', 'hpa', 'dep', 'replicas: 4'], ['sub', 'dep', 'replicas: 4']] },
      { say: 'Two new pods start, pass readiness checks and join the Service. Load spreads out.', do: [['on', 'p3'], ['on', 'p4'], ['wait', 700], ['clear', 'p1'], ['clear', 'p2'], ['sub', 'p1', '45%'], ['sub', 'p2', '45%'], ['sub', 'p3', '45%'], ['sub', 'p4', '45%']] },
      { say: 'Traffic drops. HPA waits out a 5 minute window before scaling down, so it doesn\'t flap.', do: [['sub', 'p1', '20%'], ['sub', 'p2', '20%'], ['sub', 'p3', '20%'], ['sub', 'p4', '20%'], ['wait', 900], ['go', 'hpa', 'dep', 'replicas: 2'], ['sub', 'dep', 'replicas: 2'], ['off', 'p3'], ['off', 'p4']] }
    ]
  }
},
{
  id: 'resilience', track: 'scale', title: 'Timeouts, retries and circuit breakers',
  lede: 'One slow dependency can drag down everything that calls it. Timeouts, careful retries and circuit breakers keep a failure in one place.',
  points: [
    'Set a timeout on every network call. Without one, slow calls pile up until threads or connections run out.',
    'Retry only idempotent operations, with exponential backoff and jitter, and cap retries with a budget.',
    'A circuit breaker stops calling a failing service for a while and fails fast, then tests it with a few calls.',
    'Bulkheads (separate pools) and fallbacks (cached or default answers) limit blast radius. Envoy and Istio can do much of this for you.'
  ],
  interview: 'Tell the cascading-failure story: a slow payments service exhausts checkout\'s threads, and the whole site falls over. Then fix it with timeouts, bounded retries, breakers and idempotency keys for payments.',
  quiz: [
    { q: 'Why add jitter to retry backoff?', a: ['So clients don\'t all retry at the same instant', 'To make retries faster', 'To encrypt requests'], c: 0, why: 'Random spread avoids synchronized waves hitting a recovering service.' },
    { q: 'An open circuit breaker will...', a: ['Fail calls at once without calling the service', 'Retry forever', 'Queue every call'], c: 0, why: 'It protects the caller and gives the dependency time to recover.' }
  ],
  scene: {
    h: 200, alt: 'Checkout calling Payments through a circuit breaker that opens, then half-opens and closes',
    nodes: [
      { id: 'a', label: 'Checkout', x: 55, y: 100 },
      { id: 'cb', label: 'Breaker', sub: 'closed', x: 175, y: 100, w: 96 },
      { id: 'b', label: 'Payments', x: 290, y: 100 }
    ],
    links: [['a', 'cb'], ['cb', 'b']],
    steps: [
      { say: 'Checkout calls Payments through a circuit breaker. It\'s closed, so calls flow normally.', do: [['go', 'a', 'cb', 'charge'], ['go', 'cb', 'b', 'charge'], ['ret', 'b', 'cb', 'ok'], ['ret', 'cb', 'a', 'ok']] },
      { say: 'Payments gets slow. Each call waits for the 2 second timeout, and failures add up.', do: [['bad', 'b'], ['sub', 'b', 'slow'], ['go', 'a', 'cb', 'charge'], ['no', 'cb', 'b', 'timeout'], ['sub', 'cb', '5 failures']] },
      { say: 'After 5 failures the breaker opens. Calls fail fast instead of waiting, so Checkout stays responsive.', do: [['sub', 'cb', 'open'], ['bad', 'cb'], ['unlink', 'cb', 'b'], ['go', 'a', 'cb', 'charge'], ['ret', 'cb', 'a', 'fail fast']] },
      { say: 'After a cool-down it goes half-open and lets one test call through.', do: [['clear', 'cb'], ['sub', 'cb', 'half-open'], ['clear', 'b'], ['sub', 'b', ''], ['link', 'cb', 'b'], ['go', 'cb', 'b', 'test'], ['ret', 'b', 'cb', 'ok']] },
      { say: 'The test works, so it closes again. Retries use backoff with jitter so the recovering service isn\'t flooded.', do: [['sub', 'cb', 'closed'], ['ok', 'cb'], ['go', 'a', 'cb', 'charge'], ['go', 'cb', 'b', 'charge']] }
    ]
  }
},
{
  id: 'observability', track: 'scale', title: 'Observability',
  lede: 'Observability is being able to tell what your system is doing from the outside. Metrics say something is wrong, traces say where, and logs say why.',
  points: [
    'Metrics: numbers over time. RED for services (rate, errors, duration) and USE for resources (utilization, saturation, errors).',
    'Traces follow one request across services; each hop records a span. Logs are events, best as structured JSON with the trace id.',
    'OpenTelemetry is the standard way to emit all three. Prometheus and Grafana, CloudWatch and X-Ray are common backends.',
    'Alert on symptoms users feel, measured against SLOs and an error budget, not on every CPU spike.'
  ],
  interview: 'Walk through debugging "checkout is slow": RED dashboard shows p99 up, a trace shows the slow hop, logs for that trace id show the cause. Mention SLOs and error budgets.',
  quiz: [
    { q: 'Which signal shows where time went across several services?', a: ['Metrics', 'Distributed traces', 'CPU graphs'], c: 1, why: 'A trace has a timed span for each hop of one request.' },
    { q: 'RED stands for...', a: ['Rate, Errors, Duration', 'Read, Execute, Deploy', 'Requests, Events, Disk'], c: 0, why: 'The three numbers that describe how a service treats its users.' }
  ],
  scene: {
    h: 230, alt: 'A trace passing through gateway, cart and payments, with all three sending signals to a collector',
    nodes: [
      { id: 'gw', label: 'Gateway', x: 55, y: 50 },
      { id: 'cart', label: 'Cart', x: 170, y: 50 },
      { id: 'pay', label: 'Payments', x: 285, y: 50 },
      { id: 'o', label: 'Collector', sub: 'OpenTelemetry', x: 170, y: 185, w: 120 }
    ],
    links: [['gw', 'cart'], ['cart', 'pay'], ['gw', 'o'], ['cart', 'o'], ['pay', 'o']],
    steps: [
      { say: 'A request enters the gateway, which starts a trace and gives it an id.', do: [['sub', 'gw', 'trace 7f3a'], ['go', 'gw', 'cart', 'traceparent']] },
      { say: 'Each hop passes the trace id on and records a span with its own timing.', do: [['sub', 'cart', '40 ms'], ['go', 'cart', 'pay', 'traceparent'], ['sub', 'pay', '310 ms']] },
      { say: 'All three services send metrics, logs and spans to a collector.', do: [['go', 'gw', 'o', 'metrics'], ['&go', 'cart', 'o', 'logs'], ['&go', 'pay', 'o', 'spans']] },
      { say: 'The trace shows Payments took 310 of the 360 ms. That\'s where to look.', do: [['bad', 'pay'], ['pulse', 'pay']] },
      { say: 'Alert on what users feel: p99 latency over the SLO, not a single busy CPU.', do: [['sub', 'o', 'p99 > 500ms: page'], ['pulse', 'o']] }
    ]
  }
},
/* ================= Kubernetes ================= */
{
  id: 'k8s-workloads', track: 'k8s', title: 'Pods, Deployments and Services',
  lede: 'You tell Kubernetes what you want, and controllers keep making it true. A Deployment keeps the right number of pods running; a Service gives them one stable address.',
  points: [
    'A pod is the smallest unit: one or more containers sharing a network and volumes.',
    'Deployment manages a ReplicaSet, which manages pods. Rolling updates use maxSurge and maxUnavailable.',
    'A Service finds pods by label. Types: ClusterIP (inside), NodePort, LoadBalancer, and headless (no virtual IP).',
    'Readiness probes gate traffic, liveness probes restart stuck containers, and requests and limits size each pod.'
  ],
  interview: 'The big idea is reconciliation: you declare desired state and control loops fix any drift. Explain a zero-downtime rollout and how kubectl rollout undo works.',
  quiz: [
    { q: 'How does a Service find its pods?', a: ['A label selector', 'A list of pod IPs you maintain', 'Node names'], c: 0, why: 'Any ready pod with matching labels is added automatically.' },
    { q: 'What replaces a crashed pod from a Deployment?', a: ['The ReplicaSet controller', 'The Service', 'You, with kubectl'], c: 0, why: 'It sees 2 of 3 running and creates one more.' }
  ],
  scene: {
    h: 240, alt: 'A Deployment creating pods, a Service routing to them, a pod being replaced and a rolling update',
    nodes: [
      { id: 'd', label: 'Deployment', sub: 'web, 3 copies', kind: 'doc', x: 60, y: 45, w: 110 },
      { id: 'rs', label: 'ReplicaSet', sub: 'web:v1', x: 180, y: 45, w: 96 },
      { id: 'c', label: 'Client', kind: 'user', x: 295, y: 45, w: 76 },
      { id: 'svc', label: 'Service', sub: 'app=web', x: 295, y: 125, w: 80 },
      { id: 'p1', label: 'pod', sub: 'v1', kind: 'pod', x: 50, y: 200, w: 70, hidden: true },
      { id: 'p2', label: 'pod', sub: 'v1', kind: 'pod', x: 135, y: 200, w: 70, hidden: true },
      { id: 'p3', label: 'pod', sub: 'v1', kind: 'pod', x: 220, y: 200, w: 70, hidden: true }
    ],
    links: [['d', 'rs'], ['c', 'svc']],
    steps: [
      { say: 'You declare a Deployment: run 3 copies of web:v1. It creates a ReplicaSet, which creates the pods.', do: [['go', 'd', 'rs', 'want 3'], ['on', 'p1'], ['on', 'p2'], ['on', 'p3'], ['link', 'rs', 'p1'], ['link', 'rs', 'p2'], ['link', 'rs', 'p3']] },
      { say: 'A Service gives the pods one stable name. It finds them by label, not by pod IP.', do: [['link', 'svc', 'p1'], ['link', 'svc', 'p2'], ['link', 'svc', 'p3'], ['go', 'c', 'svc', 'GET'], ['go', 'svc', 'p2', 'GET']] },
      { say: 'A pod crashes. The ReplicaSet sees 2 of 3 and starts a new one.', do: [['bad', 'p3'], ['sub', 'p3', 'crashed'], ['wait', 900], ['clear', 'p3'], ['sub', 'p3', 'new v1'], ['go', 'rs', 'p3', 'create']] },
      { say: 'Rolling update to v2: start a v2 pod, wait until it\'s ready, remove a v1 pod, repeat. No downtime.', do: [['sub', 'rs', 'web:v2'], ['sub', 'p1', 'v2'], ['ok', 'p1'], ['wait', 700], ['sub', 'p2', 'v2'], ['ok', 'p2'], ['wait', 700], ['sub', 'p3', 'v2'], ['ok', 'p3']] },
      { say: 'Traffic keeps flowing to ready pods throughout. If v2 misbehaves, kubectl rollout undo goes back.', do: [['go', 'c', 'svc', 'GET'], ['go', 'svc', 'p1', 'v2'], ['&go', 'svc', 'p3', 'v2']] }
    ]
  }
},
{
  id: 'configmaps-secrets', track: 'k8s', title: 'ConfigMaps and Secrets',
  lede: 'Configuration lives outside the image so the same image runs everywhere. ConfigMaps hold plain settings; Secrets hold sensitive values, with extra care around who can read them.',
  points: [
    'Secrets are base64-encoded, not encrypted. Turn on etcd encryption at rest, ideally with a KMS key.',
    'Mount as files rather than env vars when you can: mounted files update when the Secret changes; env vars need a restart.',
    'Lock down get/list on Secrets with RBAC. Anyone who can create pods in a namespace can read its Secrets.',
    'Never commit real secrets to git. Use External Secrets Operator or the CSI driver with AWS Secrets Manager or Vault, or Sealed Secrets and SOPS.'
  ],
  interview: 'Say "base64 is not encryption", then describe the real chain: KMS encryption at rest, tight RBAC, an external secret store and rotation.',
  quiz: [
    { q: 'Kubernetes Secrets by default are...', a: ['Encrypted with AES', 'Base64-encoded in etcd', 'Kept only in memory'], c: 1, why: 'Encryption at rest is something you configure on the API server.' },
    { q: 'Safe way to keep secrets in a GitOps repo?', a: ['Commit the raw Secret YAML', 'Sealed Secrets, SOPS or External Secrets references', 'Put them in a ConfigMap'], c: 1, why: 'The repo then holds only encrypted data or pointers, never the value itself.' }
  ],
  scene: {
    h: 240, alt: 'A ConfigMap and a Secret feeding a pod, etcd encryption and a sync from a secrets manager',
    nodes: [
      { id: 'cm', label: 'ConfigMap', sub: 'LOG_LEVEL=info', kind: 'doc', x: 60, y: 45, w: 112 },
      { id: 'sec', label: 'Secret', sub: 'DB_PASS', kind: 'doc', x: 185, y: 45, w: 96 },
      { id: 'etcd', label: 'etcd', sub: 'base64', kind: 'db', x: 295, y: 45, w: 80 },
      { id: 'pod', label: 'Pod', sub: 'env + /etc/creds', x: 110, y: 190, w: 140 },
      { id: 'sm', label: 'Secrets Mgr', sub: 'AWS / Vault', x: 280, y: 190, w: 100 }
    ],
    links: [['cm', 'pod'], ['sec', 'pod'], ['sec', 'etcd'], ['sm', 'sec']],
    steps: [
      { say: 'A ConfigMap holds plain settings and reaches the pod as an environment variable.', do: [['go', 'cm', 'pod', 'LOG_LEVEL']] },
      { say: 'A Secret is stored in etcd only base64-encoded, unless you enable encryption at rest.', do: [['go', 'sec', 'etcd', 'base64'], ['bad', 'etcd'], ['wait', 700], ['clear', 'etcd'], ['sub', 'etcd', 'KMS encrypted'], ['ok', 'etcd']] },
      { say: 'The pod mounts the Secret as a file. When the Secret changes, the file updates too.', do: [['go', 'sec', 'pod', '/etc/creds']] },
      { say: 'RBAC limits who can read Secrets. Anyone allowed to create pods here can mount them, so guard that too.', do: [['pulse', 'sec']] },
      { say: 'Many teams keep the real value in AWS Secrets Manager or Vault and sync it in.', do: [['go', 'sm', 'sec', 'sync'], ['sub', 'sec', 'synced']] }
    ]
  }
},
{
  id: 'serviceaccounts', track: 'k8s', title: 'ServiceAccounts and RBAC',
  lede: 'A ServiceAccount is a pod\'s identity. The pod proves it with a short-lived token, and RBAC decides what that identity may do in the cluster.',
  points: [
    'Each namespace has a default ServiceAccount. Set automountServiceAccountToken: false when a pod doesn\'t call the API.',
    'Tokens are projected: short-lived, audience-bound JWTs that the kubelet rotates. Since 1.24 no long-lived token Secret is made by default.',
    'Role and ClusterRole list allowed verbs on resources; RoleBinding and ClusterRoleBinding grant them to subjects.',
    'On EKS, IRSA or EKS Pod Identity swaps the token for temporary AWS credentials, so pods never hold static keys.'
  ],
  interview: 'Walk the chain: pod, ServiceAccount, token, API server authentication, RBAC authorization. Then the cloud bridge (IRSA) so nothing has static AWS keys.',
  quiz: [
    { q: 'What grants a ServiceAccount permissions in one namespace?', a: ['A Role and a RoleBinding', 'A ConfigMap', 'A NetworkPolicy'], c: 0, why: 'The Role lists verbs on resources; the RoleBinding attaches it to the account.' },
    { q: 'How do EKS pods get AWS access without static keys?', a: ['IRSA or EKS Pod Identity', 'Bake keys into the image', 'Store keys in a ConfigMap'], c: 0, why: 'AWS trusts the cluster\'s token and returns short-lived credentials for an IAM role.' }
  ],
  scene: {
    h: 240, alt: 'A pod using its ServiceAccount token with the API server, RBAC allowing one call and refusing another, and an AWS credential exchange',
    nodes: [
      { id: 'pod', label: 'Pod', sub: 'sa: reporter', kind: 'pod', x: 60, y: 60, w: 100 },
      { id: 'tok', label: 'Token', sub: 'JWT, 1h', kind: 'doc', x: 60, y: 190, w: 90, hidden: true },
      { id: 'api', label: 'API server', x: 195, y: 60, w: 96 },
      { id: 'rb', label: 'RoleBinding', sub: 'list pods', kind: 'doc', x: 290, y: 140, w: 96 },
      { id: 'aws', label: 'AWS IAM', sub: 'IRSA', x: 190, y: 200, w: 90 }
    ],
    links: [['pod', 'api'], ['api', 'rb'], ['pod', 'tok']],
    steps: [
      { say: 'Every pod runs as a ServiceAccount. This one runs as "reporter".', do: [['pulse', 'pod']] },
      { say: 'The kubelet mounts a short-lived JWT for that account into the pod and rotates it.', do: [['on', 'tok'], ['go', 'tok', 'pod', 'mounted']] },
      { say: 'The app calls the API server with the token. Authentication: it is system:serviceaccount:team:reporter.', do: [['go', 'pod', 'api', 'list pods'], ['sub', 'api', 'who: reporter']] },
      { say: 'Authorization: a RoleBinding grants reporter "get, list" on pods. Allowed.', do: [['go', 'api', 'rb', 'allowed?'], ['ret', 'rb', 'api', 'yes'], ['ret', 'api', 'pod', 'pod list'], ['ok', 'pod']] },
      { say: 'It tries to read Secrets. No rule allows it, so the answer is 403.', do: [['clear', 'pod'], ['no', 'pod', 'api', 'get secrets'], ['sub', 'api', '403']] },
      { say: 'On EKS the same kind of token is exchanged for temporary AWS credentials, so no static keys live in the pod.', do: [['link', 'pod', 'aws'], ['go', 'pod', 'aws', 'JWT'], ['ret', 'aws', 'pod', 'temp creds'], ['ok', 'aws']] }
    ]
  }
},
{
  id: 'statefulset', track: 'k8s', title: 'StatefulSets',
  lede: 'A StatefulSet runs pods that need to keep their identity and their disk: databases, Kafka, etcd. Each pod gets a stable name, its own volume, and starts in order.',
  points: [
    'Pods are named web-0, web-1, web-2 and created and removed in order (podManagementPolicy: Parallel skips the ordering).',
    'volumeClaimTemplates give each pod its own PersistentVolumeClaim, which follows it to any node.',
    'A headless Service (clusterIP: None) gives each pod its own DNS name, like db-0.db.ns.svc.cluster.local.',
    'It doesn\'t make an app highly available on its own. Replication and failover still come from the app or an operator.'
  ],
  interview: 'Contrast with Deployments: interchangeable pods versus pods with identity. A StatefulSet alone isn\'t an HA database; an operator handles failover, and on AWS a managed database is often the better answer.',
  quiz: [
    { q: 'db-1 is rescheduled to another node. What happens to its data?', a: ['It\'s lost', 'The same PVC reattaches', 'It\'s copied from db-0'], c: 1, why: 'The claim belongs to db-1 by name, so it follows the pod.' },
    { q: 'Which Service gives each StatefulSet pod its own DNS name?', a: ['LoadBalancer', 'Headless (clusterIP: None)', 'NodePort'], c: 1, why: 'Headless Services publish one DNS record per pod.' }
  ],
  scene: {
    h: 250, alt: 'Three ordered pods each with its own volume, one restarting and reattaching its volume',
    nodes: [
      { id: 'hs', label: 'Headless svc', sub: 'db', x: 170, y: 35, w: 120 },
      { id: 'p0', label: 'db-0', kind: 'pod', x: 60, y: 120, hidden: true },
      { id: 'p1', label: 'db-1', kind: 'pod', x: 170, y: 120, hidden: true },
      { id: 'p2', label: 'db-2', kind: 'pod', x: 280, y: 120, hidden: true },
      { id: 'v0', label: 'pvc db-0', kind: 'db', x: 60, y: 210, hidden: true },
      { id: 'v1', label: 'pvc db-1', kind: 'db', x: 170, y: 210, hidden: true },
      { id: 'v2', label: 'pvc db-2', kind: 'db', x: 280, y: 210, hidden: true }
    ],
    links: [['p0', 'v0', 'hidden'], ['p1', 'v1', 'hidden'], ['p2', 'v2', 'hidden']],
    steps: [
      { say: 'The StatefulSet creates db-0 first, with its own volume, and waits until it\'s ready.', do: [['on', 'p0'], ['on', 'v0'], ['link', 'p0', 'v0'], ['wait', 500], ['ok', 'p0']] },
      { say: 'Then db-1, then db-2, each with its own PersistentVolumeClaim.', do: [['on', 'p1'], ['on', 'v1'], ['link', 'p1', 'v1'], ['wait', 700], ['ok', 'p1'], ['on', 'p2'], ['on', 'v2'], ['link', 'p2', 'v2'], ['wait', 700], ['ok', 'p2']] },
      { say: 'The headless Service gives each pod its own DNS name: db-0.db, db-1.db, db-2.db.', do: [['link', 'hs', 'p0'], ['link', 'hs', 'p1'], ['link', 'hs', 'p2'], ['go', 'hs', 'p0', 'db-0.db'], ['&go', 'hs', 'p1', 'db-1.db'], ['&go', 'hs', 'p2', 'db-2.db']] },
      { say: 'db-1 dies. It comes back with the same name and the same volume, so its data is still there.', do: [['bad', 'p1'], ['unlink', 'p1', 'v1'], ['wait', 900], ['clear', 'p1'], ['sub', 'p1', 'restarted'], ['link', 'p1', 'v1'], ['go', 'v1', 'p1', 'same data'], ['ok', 'p1']] },
      { say: 'Scaling down removes the highest number first. db-2\'s volume is kept until you delete it.', do: [['off', 'p2'], ['unlink', 'p2', 'v2'], ['unlink', 'hs', 'p2'], ['sub', 'v2', 'kept']] }
    ]
  }
},
{
  id: 'leaderworkerset', track: 'k8s', title: 'LeaderWorkerSet',
  lede: 'Some models are too big for one machine, so one copy of the model runs across several pods: a leader and its workers. LeaderWorkerSet (LWS) treats each such group as one unit to create, scale, update and restart.',
  points: [
    'Spec has a leaderTemplate, a workerTemplate and a size. replicas counts groups, so replicas 2 with size 3 is 6 pods.',
    'Each pod learns its group index, worker index and the leader\'s address (LWS_LEADER_ADDRESS) from labels and env vars.',
    'With RecreateGroupOnPodRestart, one failed pod restarts the whole group, because a partial group can\'t serve.',
    'Exclusive topology placement keeps a group on one rack or zone. vLLM, SGLang and llm-d use LWS for multi-node serving.'
  ],
  interview: 'For "serve a 400B model on 8-GPU nodes": tensor parallel inside a node, pipeline parallel across nodes, each model replica as an LWS group, autoscale on queue depth, and route with an inference-aware gateway.',
  quiz: [
    { q: 'An LWS with replicas: 3 and size: 4 runs how many pods?', a: ['3', '12', '7'], c: 1, why: 'size counts the leader plus workers in a group; replicas counts groups.' },
    { q: 'Why recreate the whole group when one worker dies?', a: ['The model is split across them, so a partial group can\'t serve', 'To save money', 'Kubernetes requires it for every pod'], c: 0, why: 'Every shard of the model is needed to answer a request.' }
  ],
  scene: {
    h: 250, alt: 'Two leader and worker groups serving a gateway, with one group restarting together',
    nodes: [
      { id: 'gw', label: 'Gateway', x: 80, y: 35 },
      { id: 'lws', label: 'LWS', sub: 'replicas 2, size 3', kind: 'doc', x: 250, y: 35, w: 150 },
      { id: 'g0', label: 'Group 0', kind: 'zone', x: 88, y: 165, w: 164, h: 140, hidden: true },
      { id: 'g1', label: 'Group 1', kind: 'zone', x: 254, y: 165, w: 160, h: 140, hidden: true },
      { id: 'l0', label: 'leader', sub: 'rank 0', kind: 'pod', x: 88, y: 135, w: 110, hidden: true },
      { id: 'w01', label: 'worker', kind: 'pod', x: 56, y: 200, w: 60, hidden: true },
      { id: 'w02', label: 'worker', kind: 'pod', x: 122, y: 200, w: 60, hidden: true },
      { id: 'l1', label: 'leader', sub: 'rank 0', kind: 'pod', x: 254, y: 135, w: 110, hidden: true },
      { id: 'w11', label: 'worker', kind: 'pod', x: 222, y: 200, w: 60, hidden: true },
      { id: 'w12', label: 'worker', kind: 'pod', x: 288, y: 200, w: 60, hidden: true }
    ],
    links: [],
    steps: [
      { say: 'One copy of a big model is split across a leader and two workers. Together they are one replica.', do: [['on', 'g0'], ['on', 'l0'], ['on', 'w01'], ['on', 'w02'], ['link', 'l0', 'w01'], ['link', 'l0', 'w02']] },
      { say: 'LeaderWorkerSet manages that group as a unit. replicas: 2 creates a second full group.', do: [['go', 'lws', 'l1', 'group 1'], ['on', 'g1'], ['on', 'l1'], ['on', 'w11'], ['on', 'w12'], ['link', 'l1', 'w11'], ['link', 'l1', 'w12']] },
      { say: 'Workers find their leader through LWS_LEADER_ADDRESS and join it, for example for tensor parallel.', do: [['go', 'w01', 'l0', 'join'], ['&go', 'w02', 'l0', 'join'], ['&go', 'w11', 'l1', 'join'], ['&go', 'w12', 'l1', 'join']] },
      { say: 'Requests go to the leaders. Each group answers as one model server.', do: [['link', 'gw', 'l0'], ['link', 'gw', 'l1'], ['go', 'gw', 'l0', 'prompt'], ['&go', 'gw', 'l1', 'prompt']] },
      { say: 'A worker in group 1 fails. Half a model can\'t serve, so the whole group is recreated together.', do: [['bad', 'w12'], ['wait', 700], ['bad', 'l1'], ['bad', 'w11'], ['unlink', 'gw', 'l1'], ['wait', 1000], ['clear', 'l1'], ['clear', 'w11'], ['clear', 'w12'], ['sub', 'l1', 'restarted']] },
      { say: 'Group 1 is back. Groups scale, roll out and get placed together, for example one group per rack.', do: [['link', 'gw', 'l1'], ['ok', 'l1'], ['ok', 'l0'], ['go', 'gw', 'l1', 'prompt']] }
    ]
  }
},
{
  id: 'helm', track: 'k8s', title: 'Helm charts',
  lede: 'Helm packages Kubernetes YAML as a chart: templates plus default values. You install it with your own values, and Helm keeps a numbered release history you can roll back.',
  points: [
    'A chart has Chart.yaml, values.yaml and templates/ (Go templates, with shared snippets in _helpers.tpl).',
    'Values precedence: chart defaults, then each -f file in order, then --set flags. The last one wins.',
    'helm template or helm install --dry-run shows the rendered YAML; helm lint catches mistakes.',
    'Releases are stored as Secrets in the namespace. Charts can live in OCI registries. Kustomize is the template-free alternative, and Argo CD or Flux can render Helm for GitOps.'
  ],
  interview: 'Explain values precedence, reviewing rendered output before applying, and how charts fit GitOps. Point out that values files must not hold real secrets.',
  quiz: [
    { q: 'Which wins: values.yaml, -f prod.yaml, or --set?', a: ['values.yaml', '-f prod.yaml', '--set'], c: 2, why: '--set is applied last, so it overrides files.' },
    { q: 'How do you see what YAML a chart produces without installing it?', a: ['helm template', 'helm rollback', 'kubectl logs'], c: 0, why: 'It renders locally and prints the manifests.' }
  ],
  scene: {
    h: 240, alt: 'Chart templates and values being rendered by Helm into manifests and installed as releases',
    nodes: [
      { id: 'ch', label: 'templates/', sub: 'chart', kind: 'doc', x: 60, y: 40, w: 104 },
      { id: 'v', label: 'values.yaml', sub: 'replicas: 2', kind: 'doc', x: 60, y: 120, w: 104 },
      { id: 'pv', label: 'prod.yaml', sub: 'replicas: 6', kind: 'doc', x: 60, y: 200, w: 104 },
      { id: 'h', label: 'helm', sub: 'render', x: 180, y: 120, w: 80 },
      { id: 'm', label: 'Manifests', sub: 'Deployment…', kind: 'doc', x: 285, y: 55, w: 100 },
      { id: 'k', label: 'Cluster', sub: 'no release', x: 285, y: 190, w: 100 }
    ],
    links: [['ch', 'h'], ['v', 'h'], ['pv', 'h'], ['h', 'm'], ['m', 'k']],
    steps: [
      { say: 'A chart is a folder of templated YAML plus default values.', do: [['pulse', 'ch'], ['&pulse', 'v']] },
      { say: 'You add environment overrides. Later values win: -f prod.yaml, then any --set flags.', do: [['pulse', 'pv']] },
      { say: 'Helm merges the values and renders the templates into plain Kubernetes YAML.', do: [['go', 'ch', 'h', 'templates'], ['&go', 'v', 'h', 'defaults'], ['&go', 'pv', 'h', 'overrides'], ['go', 'h', 'm', 'render'], ['sub', 'm', 'replicas: 6']] },
      { say: 'helm install applies them and records release 1.', do: [['go', 'm', 'k', 'apply'], ['sub', 'k', 'release 1'], ['ok', 'k']] },
      { say: 'helm upgrade makes release 2. It breaks, so helm rollback restores release 1\'s manifests.', do: [['sub', 'k', 'release 2'], ['clear', 'k'], ['go', 'm', 'k', 'upgrade'], ['bad', 'k'], ['wait', 900], ['clear', 'k'], ['sub', 'k', 'back to 1'], ['ok', 'k']] }
    ]
  }
},
/* ================= Service mesh and certificates ================= */
{
  id: 'istio', track: 'mesh', title: 'Istio service mesh',
  lede: 'Istio puts a proxy in the path of every service call, so you get mTLS, traffic control and telemetry without changing application code.',
  points: [
    'Data plane: an Envoy sidecar per pod, or in ambient mode a per-node ztunnel with optional waypoint proxies. Control plane: istiod.',
    'istiod gives each proxy config and a short-lived certificate for its ServiceAccount identity.',
    'PeerAuthentication STRICT enforces mTLS; AuthorizationPolicy says who may call whom.',
    'VirtualService and DestinationRule (or Gateway API HTTPRoutes) handle canaries, retries, timeouts and outlier detection.'
  ],
  interview: 'Name the problems it solves (zero-trust mTLS, traffic control, uniform telemetry) and the costs (complexity, latency, memory). Mention ambient mode as the lighter option.',
  quiz: [
    { q: 'Which Istio component hands out workload certificates?', a: ['Envoy', 'istiod', 'kube-proxy'], c: 1, why: 'istiod acts as the mesh CA and pushes certs to proxies.' },
    { q: 'Which resource enforces mTLS-only traffic in a namespace?', a: ['PeerAuthentication in STRICT mode', 'A ConfigMap', 'An HPA'], c: 0, why: 'STRICT rejects plain-text connections to workloads.' }
  ],
  scene: {
    h: 220, alt: 'Two pods with Envoy sidecars getting certificates from istiod and talking over mTLS',
    nodes: [
      { id: 'i', label: 'istiod', sub: 'config + certs', x: 170, y: 35, w: 120 },
      { id: 'za', label: 'Pod A', kind: 'zone', x: 88, y: 155, w: 156, h: 96 },
      { id: 'zb', label: 'Pod B', kind: 'zone', x: 254, y: 155, w: 156, h: 96 },
      { id: 'aa', label: 'app', x: 50, y: 165, w: 58, h: 40 },
      { id: 'ea', label: 'Envoy', x: 122, y: 165, w: 68, h: 40 },
      { id: 'eb', label: 'Envoy', x: 216, y: 165, w: 68, h: 40 },
      { id: 'ab', label: 'app', x: 290, y: 165, w: 58, h: 40 }
    ],
    links: [['aa', 'ea'], ['eb', 'ab'], ['i', 'ea'], ['i', 'eb']],
    steps: [
      { say: 'Istio places an Envoy proxy next to each app container. The apps don\'t change.', do: [['pulse', 'ea'], ['&pulse', 'eb']] },
      { say: 'istiod pushes routing config and a short-lived certificate to each proxy, tied to its ServiceAccount.', do: [['go', 'i', 'ea', 'cert'], ['&go', 'i', 'eb', 'cert']] },
      { say: 'App A makes a plain HTTP call. Its own Envoy intercepts it.', do: [['go', 'aa', 'ea', 'GET /cart']] },
      { say: 'The two Envoys connect with mTLS: encrypted, and each proves who it is.', do: [['hot', 'ea', 'eb'], ['go', 'ea', 'eb', 'mTLS']] },
      { say: 'Envoy B checks the AuthorizationPolicy (may A call this?), then hands the request to App B.', do: [['ok', 'eb'], ['go', 'eb', 'ab', 'GET /cart'], ['ret', 'ab', 'eb', '200'], ['ret', 'eb', 'ea', '200'], ['ret', 'ea', 'aa', '200']] },
      { say: 'Because every call passes a proxy, retries, timeouts, traffic splits, metrics and traces come for free.', do: [['sub', 'ea', 'metrics'], ['sub', 'eb', 'retries'], ['pulse', 'i']] }
    ]
  }
},
{
  id: 'cert-manager', track: 'mesh', title: 'cert-manager',
  lede: 'cert-manager gets TLS certificates for your cluster and renews them before they expire. You declare the certificate you want; it handles keys, challenges and renewal.',
  points: [
    'Custom resources: Issuer or ClusterIssuer (where certs come from), Certificate (what you want), plus CertificateRequest, Order and Challenge.',
    'ACME HTTP-01 serves a token over HTTP; DNS-01 sets a TXT record (needed for wildcards, for example with a Route 53 solver).',
    'Certificates land in a Secret (tls.crt, tls.key) that a Gateway or Ingress uses. Renewal happens at about two thirds of the lifetime.',
    'Private CA issuers cover internal mTLS; istio-csr lets cert-manager act as Istio\'s CA. On AWS, ACM does this job for ALB and CloudFront.'
  ],
  interview: 'Describe the renewal loop and how it fails: rate limits, DNS propagation, and expired certificates causing outages. Use Let\'s Encrypt staging while testing.',
  quiz: [
    { q: 'You need *.example.com. Which challenge?', a: ['HTTP-01', 'DNS-01', 'Neither works'], c: 1, why: 'Wildcard certificates require proving control of DNS.' },
    { q: 'Where does cert-manager put the issued certificate?', a: ['A Kubernetes Secret', 'A ConfigMap', 'Inside the pod image'], c: 0, why: 'A TLS Secret, which the Gateway or Ingress references.' }
  ],
  scene: {
    h: 240, alt: 'cert-manager getting a certificate from an ACME server, proving domain control and storing the cert in a Secret',
    nodes: [
      { id: 'cr', label: 'Certificate', sub: 'shop.example', kind: 'doc', x: 60, y: 45, w: 108 },
      { id: 'cm', label: 'cert-manager', x: 185, y: 45, w: 108 },
      { id: 'is', label: 'Issuer', sub: 'ACME', kind: 'doc', x: 297, y: 45, w: 76 },
      { id: 'sec', label: 'Secret', sub: 'empty', kind: 'doc', x: 60, y: 190, w: 100 },
      { id: 'gw', label: 'Gateway', sub: 'needs TLS', x: 175, y: 190, w: 96 },
      { id: 'le', label: 'ACME CA', sub: 'Let\'s Encrypt', x: 290, y: 190, w: 92 }
    ],
    links: [['cr', 'cm'], ['cm', 'is'], ['cm', 'le'], ['cm', 'sec'], ['sec', 'gw'], ['le', 'gw']],
    steps: [
      { say: 'You declare a Certificate for shop.example.com, issued by a Let\'s Encrypt Issuer.', do: [['go', 'cr', 'cm', 'want cert'], ['go', 'cm', 'is', 'which CA?'], ['ret', 'is', 'cm', 'ACME']] },
      { say: 'cert-manager creates a private key and places an order with the ACME server.', do: [['go', 'cm', 'le', 'order']] },
      { say: 'The CA says: prove you own the domain. cert-manager serves a token at /.well-known/acme-challenge and the CA fetches it (HTTP-01).', do: [['ret', 'le', 'cm', 'challenge'], ['go', 'le', 'gw', 'GET token'], ['ret', 'gw', 'le', 'token']] },
      { say: 'Proof accepted. The signed cert and key go into a Secret, and the Gateway uses it for TLS.', do: [['ret', 'le', 'cm', 'cert'], ['go', 'cm', 'sec', 'store'], ['sub', 'sec', '90 days'], ['go', 'sec', 'gw', 'tls.crt'], ['sub', 'gw', 'HTTPS ok'], ['ok', 'gw']] },
      { say: 'Around day 60 of 90, cert-manager renews automatically. Nobody has to remember.', do: [['sub', 'sec', 'day 60'], ['go', 'cm', 'le', 'renew'], ['ret', 'le', 'cm', 'new cert'], ['go', 'cm', 'sec', 'update'], ['sub', 'sec', 'fresh 90 days'], ['ok', 'sec']] }
    ]
  }
},
/* ================= AI inference systems ================= */
{
  id: 'model-sizing', track: 'ai', title: 'LLM model sizing math',
  lede: 'Before picking GPUs, do two sums: memory for the weights, and memory for the KV cache your users\' context needs. Add some overhead and divide by one GPU\'s memory.',
  points: [
    'Shortcut to remember: 2 GB per billion parameters at 16-bit. A 70B model is about 140 GB; an 8B model about 16 GB.',
    'Grouped-query attention shrinks the KV cache: Llama 3 70B has 64 query heads but only 8 KV heads, so 8 times less KV memory.',
    'Keep 10 to 20% for activations, CUDA graphs and fragmentation (vLLM\'s gpu_memory_utilization defaults to 0.9).',
    'Training needs far more: about 16 bytes per parameter with Adam in mixed precision (weights, gradients, FP32 master copy, two optimizer states).'
  ],
  formulas: [
    { f: 'Weights = parameters × bytes per parameter', ex: '70B × 2 bytes (BF16) = 140 GB.' },
    { f: 'Bytes: FP32 4 · BF16 2 · FP8 or INT8 1 · INT4 0.5', ex: '70B at INT4 ≈ 35 GB.' },
    { f: 'KV per token = 2 × layers × KV heads × head dim × bytes', ex: 'Llama 3 70B: 2 × 80 × 8 × 128 × 2 = 320 KB per token.' },
    { f: 'KV total = KV per token × tokens in flight', ex: '32 users × 8,192 tokens × 320 KB ≈ 86 GB.' },
    { f: 'GPUs = (weights + KV) × 1.1 ÷ GPU memory', ex: '(140 + 86) × 1.1 ÷ 80 ≈ 3.1, round up to 4 H100s.' }
  ],
  calc: {
    inputs: [
      { k: 'p', label: 'Parameters (billions)', v: 70 },
      { k: 'b', label: 'Bytes per weight', v: 2 },
      { k: 'L', label: 'Layers', v: 80 },
      { k: 'H', label: 'KV heads', v: 8 },
      { k: 'D', label: 'Head dim', v: 128 },
      { k: 'kb', label: 'Bytes per KV value', v: 2 },
      { k: 'u', label: 'Concurrent users', v: 32 },
      { k: 'ctx', label: 'Tokens per user', v: 8192 },
      { k: 'oh', label: 'Overhead (%)', v: 10 },
      { k: 'g', label: 'GPU memory (GB)', v: 80 }
    ],
    run: v => {
      const w = v.p * v.b;
      const per = 2 * v.L * v.H * v.D * v.kb;
      const kv = per * v.u * v.ctx / 1e9;
      const tot = (w + kv) * (1 + v.oh / 100);
      const raw = tot / v.g;
      let p2 = 1; while (p2 < raw) p2 *= 2;
      return [['Weights', fmt(w) + ' GB'], ['KV per token', fmt(per / 1024) + ' KB'], ['KV cache total', fmt(kv) + ' GB'],
        ['Total with overhead', fmt(tot) + ' GB'], ['GPUs (exact)', fmt(raw, 2)], ['GPUs for tensor parallel', fmt(p2, 0), 1]];
    }
  },
  interview: 'Do the math out loud: weights first, then KV cache for the stated users and context, then overhead and GPU count. Mention the levers: quantize (FP8 halves memory), shorten context, use GQA models, or add GPUs with tensor parallel inside one NVLink node.',
  quiz: [
    { q: 'Memory for a 13B model\'s weights at BF16?', a: ['13 GB', '26 GB', '52 GB'], c: 1, why: '13 billion × 2 bytes = 26 GB.' },
    { q: 'Why does grouped-query attention matter for serving?', a: ['Fewer KV heads means a much smaller KV cache', 'It makes the weights smaller', 'It removes the need for GPUs'], c: 0, why: 'KV size scales with the number of KV heads, so more users fit.' },
    { q: '8 users × 4,000 tokens at 128 KB of KV per token need about...', a: ['4 GB', '40 GB', '400 MB'], c: 0, why: '32,000 tokens × 128 KB ≈ 4.2 GB.' }
  ],
  scene: {
    h: 290, alt: 'Weights and KV cache memory adding up to a total that is spread over GPUs',
    nodes: [
      { id: 'm', label: 'Llama 3 70B', sub: '70B params', kind: 'doc', x: 72, y: 40, w: 124 },
      { id: 'u', label: 'Users', sub: '32 × 8k tokens', kind: 'user', x: 72, y: 125, w: 124 },
      { id: 'w', label: 'Weights', sub: '?', x: 248, y: 40, w: 150 },
      { id: 'kv', label: 'KV cache', sub: '?', x: 248, y: 125, w: 150 },
      { id: 'tot', label: 'Need', sub: '?', x: 170, y: 200, w: 150 },
      { id: 'g1', label: 'H100', sub: '80 GB', kind: 'pod', x: 50, y: 262, w: 70, h: 40, hidden: true },
      { id: 'g2', label: 'H100', sub: '80 GB', kind: 'pod', x: 130, y: 262, w: 70, h: 40, hidden: true },
      { id: 'g3', label: 'H100', sub: '80 GB', kind: 'pod', x: 210, y: 262, w: 70, h: 40, hidden: true },
      { id: 'g4', label: 'H100', sub: '80 GB', kind: 'pod', x: 290, y: 262, w: 70, h: 40, hidden: true }
    ],
    links: [['m', 'w'], ['u', 'kv'], ['w', 'tot'], ['kv', 'tot']],
    steps: [
      { say: 'Weights first: 70 billion parameters × 2 bytes each at BF16.', do: [['go', 'm', 'w', '70B × 2 B'], ['sub', 'w', '140 GB']] },
      { say: 'Every token in context keeps a key and a value per layer: 2 × 80 layers × 8 KV heads × 128 dims × 2 bytes = 320 KB.', do: [['pulse', 'kv'], ['sub', 'kv', '320 KB per token']] },
      { say: 'Multiply by tokens in flight: 32 users × 8,192 tokens ≈ 262k tokens ≈ 86 GB.', do: [['go', 'u', 'kv', '262k tokens'], ['sub', 'kv', '≈ 86 GB']] },
      { say: 'Add about 10% for activations and fragmentation: (140 + 86) × 1.1 ≈ 249 GB.', do: [['go', 'w', 'tot', '140'], ['&go', 'kv', 'tot', '86'], ['sub', 'tot', '≈ 249 GB']] },
      { say: 'One H100 holds 80 GB. 249 ÷ 80 ≈ 3.1, and tensor parallel wants 2, 4 or 8 GPUs, so 4.', do: [['on', 'g1'], ['on', 'g2'], ['on', 'g3'], ['on', 'g4'], ['sub', 'tot', '4 × H100'], ['ok', 'tot']] },
      { say: 'At FP8, weights halve to 70 GB and the KV cache to about 43 GB: roughly 124 GB, so 2 GPUs.', do: [['clear', 'tot'], ['sub', 'w', '70 GB (FP8)'], ['sub', 'kv', '≈ 43 GB (FP8)'], ['sub', 'tot', '≈ 124 GB → 2 GPUs'], ['off', 'g3'], ['off', 'g4'], ['ok', 'tot']] }
    ]
  }
},
{
  id: 'prefill-decode', track: 'ai', title: 'Prefill and decode',
  lede: 'Every LLM request has two phases. Prefill reads the whole prompt in one parallel pass and fills the KV cache; compute is the limit. Decode then makes one token at a time, rereading the weights every step; memory bandwidth is the limit.',
  points: [
    'TTFT (time to first token) comes from queueing plus prefill. TPOT or inter-token latency comes from decode.',
    'Batching decode steps shares each weight read across many users, so throughput rises with batch size until the KV cache is full.',
    'A long prefill can stall other users\' decoding. Chunked prefill splits it into pieces mixed with decode steps.',
    'Prefix caching reuses KV for a shared system prompt, skipping most of the prefill. Disaggregated serving runs prefill and decode on separate pools (llm-d, NVIDIA Dynamo).'
  ],
  formulas: [
    { f: 'Prefill FLOPs ≈ 2 × parameters × prompt tokens', ex: '8B × 2 × 2,000 = 32 TFLOP: tens of milliseconds on one H100.' },
    { f: 'Decode tokens/s per sequence ≤ memory bandwidth ÷ model bytes', ex: 'H100 3.35 TB/s ÷ 16 GB (8B at BF16) ≈ 200 tokens/s at batch 1.' },
    { f: 'Response time ≈ TTFT + output tokens × TPOT', ex: '0.3 s + 500 × 20 ms = 10.3 s.' }
  ],
  calc: {
    inputs: [
      { k: 'p', label: 'Parameters (billions)', v: 8 },
      { k: 'b', label: 'Bytes per weight', v: 2 },
      { k: 'bw', label: 'Memory bandwidth (TB/s)', v: 3.35 },
      { k: 'tf', label: 'Usable TFLOPS', v: 400 },
      { k: 'pin', label: 'Prompt tokens', v: 2000 },
      { k: 'out', label: 'Output tokens', v: 500 }
    ],
    run: v => {
      const pre = 2 * v.p * 1e9 * v.pin / (v.tf * 1e12);
      const tps = v.bw * 1e12 / (v.p * 1e9 * v.b);
      const tpot = 1 / tps;
      return [['Prefill (ideal)', fmt(pre * 1000, 0) + ' ms'], ['Decode ceiling, batch 1', fmt(tps, 0) + ' tokens/s'],
        ['Time per output token', fmt(tpot * 1000, 1) + ' ms'], ['Whole response (ideal)', fmt(pre + v.out * tpot, 1) + ' s', 1]];
    }
  },
  interview: 'Name the bottleneck of each phase and the knobs for each. RAG and long documents are prefill-heavy; chat with long answers is decode-heavy. That is why you watch TTFT and TPOT separately and may scale prefill and decode pools separately.',
  quiz: [
    { q: 'Decode is usually limited by...', a: ['GPU memory bandwidth', 'Network latency', 'Disk speed'], c: 0, why: 'Each step reads all the weights to produce one token per sequence.' },
    { q: 'The first word takes a while, then text streams quickly. Which phase is slow?', a: ['Queueing and prefill (TTFT)', 'Decode (TPOT)', 'The tokenizer'], c: 0, why: 'Everything before the first token is queueing plus prefill.' },
    { q: 'What does prefix caching save?', a: ['Recomputing prefill for a shared prompt prefix', 'Decode steps', 'Weight memory'], c: 0, why: 'The KV for the shared part is already in cache.' }
  ],
  scene: {
    h: 270, alt: 'A prompt processed in one parallel prefill pass, then tokens decoded one at a time, then split into prefill and decode pools',
    nodes: [
      { id: 'p', label: 'Prompt', sub: '2,000 tokens', kind: 'user', x: 58, y: 40, w: 108 },
      { id: 'gpu', label: 'GPU', sub: 'model weights', x: 190, y: 40, w: 120 },
      { id: 'o', label: 'Output', sub: '', x: 295, y: 125, w: 82 },
      { id: 'kv', label: 'KV cache', sub: 'empty', kind: 'db', x: 140, y: 140, w: 120 },
      { id: 'pf', label: 'Prefill pool', x: 75, y: 235, w: 120, hidden: true },
      { id: 'dc', label: 'Decode pool', x: 250, y: 235, w: 120, hidden: true }
    ],
    links: [['p', 'gpu'], ['gpu', 'kv'], ['gpu', 'o']],
    steps: [
      { say: 'Prefill: all 2,000 prompt tokens go through the model together in one big parallel pass. Compute is the limit.', do: [['sub', 'gpu', 'compute bound'], ['go', 'p', 'gpu', 'all 2,000 tokens'], ['pulse', 'gpu']] },
      { say: 'It writes a key and value for every prompt token into the KV cache and emits the first token. That moment is TTFT.', do: [['go', 'gpu', 'kv', 'K, V × 2,000'], ['sub', 'kv', '2,000 tokens'], ['go', 'gpu', 'o', 'The'], ['sub', 'o', 'The']] },
      { say: 'Decode: each new token needs a full pass that rereads all the weights for a single token. Memory bandwidth is the limit.', do: [['sub', 'gpu', 'bandwidth bound'], ['go', 'kv', 'gpu', 'read KV'], ['go', 'gpu', 'o', 'cat'], ['sub', 'o', 'The cat'], ['go', 'gpu', 'kv', '+1 K,V'], ['sub', 'kv', '2,001 tokens']] },
      { say: 'This repeats once per output token. Time per output token (TPOT) sets how fast text streams.', do: [['go', 'gpu', 'o', 'sat'], ['sub', 'o', '… sat'], ['go', 'gpu', 'o', 'down'], ['sub', 'o', '… down'], ['sub', 'kv', '2,003 tokens']] },
      { say: 'Batching many users\' decode steps shares each weight read, so throughput climbs with batch size until the KV cache fills.', do: [['sub', 'gpu', 'batch of 64'], ['sub', 'kv', 'nearly full'], ['pulse', 'kv']] },
      { say: 'At scale, split them: a prefill pool and a decode pool, with the KV cache handed across. llm-d and NVIDIA Dynamo do this.', do: [['on', 'pf'], ['on', 'dc'], ['link', 'pf', 'dc'], ['link', 'p', 'pf'], ['link', 'dc', 'o'], ['go', 'p', 'pf', 'prompt'], ['go', 'pf', 'dc', 'KV cache'], ['go', 'dc', 'o', 'tokens'], ['ok', 'dc']] }
    ]
  }
},
{
  id: 'llm-serving', track: 'ai', title: 'Serving LLMs at scale',
  lede: 'An LLM server isn\'t a normal web server: requests vary a hundredfold in cost, and KV cache memory decides how many users fit. Continuous batching keeps the GPU busy, and a cache-aware router sends each request where its prompt is already cached.',
  points: [
    'Continuous batching lets new requests join at any decode step instead of waiting for a whole batch to finish.',
    'PagedAttention (vLLM) stores the KV cache in small pages so memory isn\'t wasted on fragmentation.',
    'Prefix-cache-aware routing (llm-d\'s scheduler, the Gateway API Inference Extension) picks the replica that holds the prompt prefix and has a short queue.',
    'Autoscale on queue depth, KV cache use or TTFT, not CPU. Loading a big model takes minutes, so keep warm spare capacity.'
  ],
  formulas: [
    { f: 'Replicas = peak tokens/s ÷ tokens/s per replica × (1 + headroom)', ex: '20,000 ÷ 2,500 × 1.3 = 10.4, round up to 11.' },
    { f: 'Users per replica ≈ free KV memory ÷ (KV per token × average context)', ex: '40 GB ÷ (128 KB × 4,000) ≈ 76 users.' },
    { f: 'Cost per 1M tokens = GPU $/hour ÷ (tokens/s × 3,600) × 1M', ex: '$4 ÷ (2,500 × 3,600) × 1M ≈ $0.44.' }
  ],
  calc: {
    inputs: [
      { k: 'peak', label: 'Peak output tokens/s', v: 20000 },
      { k: 'per', label: 'Tokens/s per replica', v: 2500 },
      { k: 'hr', label: 'Headroom (%)', v: 30 },
      { k: 'free', label: 'Free KV memory (GB)', v: 40 },
      { k: 'kv', label: 'KV per token (KB)', v: 128 },
      { k: 'ctx', label: 'Average context (tokens)', v: 4000 },
      { k: 'usd', label: 'Replica cost ($/hour)', v: 4 }
    ],
    run: v => [
      ['Replicas', fmt(Math.ceil(v.peak / v.per * (1 + v.hr / 100)), 0), 1],
      ['Users per replica (KV limit)', fmt(Math.floor(v.free * 1e9 / (v.kv * 1024 * v.ctx)), 0)],
      ['Cost per 1M output tokens', '$' + fmt(v.usd / (v.per * 3600) * 1e6, 2)]
    ]
  },
  interview: 'Walk a design: gateway, cache-aware inference scheduler, vLLM replicas (LWS groups for multi-node models), autoscaling on queue depth, SLOs on TTFT and TPOT, and cost per million tokens. Mention warm capacity because cold starts are slow.',
  quiz: [
    { q: 'Continuous batching means...', a: ['New requests join the running batch at any decode step', 'Requests wait until 32 have arrived', 'Each request gets its own GPU'], c: 0, why: 'The batch is refilled every step, so the GPU stays busy.' },
    { q: 'Best signal to autoscale an LLM server?', a: ['CPU utilization', 'Queue depth or KV cache usage', 'Disk IOPS'], c: 1, why: 'The GPU and its memory are the bottleneck; CPU tells you little.' }
  ],
  scene: {
    h: 240, alt: 'An inference gateway routing to replicas by cache hits and queue length, then autoscaling a new replica',
    nodes: [
      { id: 'u', label: 'Users', kind: 'user', x: 45, y: 120, w: 76 },
      { id: 'gw', label: 'Inference GW', sub: 'cache-aware', x: 160, y: 120, w: 112 },
      { id: 'r1', label: 'vLLM 1', sub: 'has prefix A', x: 285, y: 45, w: 100 },
      { id: 'r2', label: 'vLLM 2', sub: 'queue 9', x: 285, y: 120, w: 100 },
      { id: 'r3', label: 'vLLM 3', sub: 'new', x: 285, y: 195, w: 100, hidden: true }
    ],
    links: [['u', 'gw'], ['gw', 'r1'], ['gw', 'r2']],
    steps: [
      { say: 'A request arrives with a system prompt seen before. The gateway checks each replica\'s cache and queue.', do: [['go', 'u', 'gw', 'prompt A…'], ['go', 'gw', 'r1', '?'], ['&go', 'gw', 'r2', '?'], ['ret', 'r1', 'gw', 'prefix hit']] },
      { say: 'Replica 1 already holds prefix A in its KV cache, so most of the prefill is skipped. The request goes there.', do: [['go', 'gw', 'r1', 'prompt A'], ['ok', 'r1']] },
      { say: 'Continuous batching: at every decode step, finished requests leave and waiting ones join, so the GPU stays full.', do: [['clear', 'r1'], ['sub', 'r1', 'batch 48 → 49'], ['go', 'u', 'gw', 'new'], ['go', 'gw', 'r1', 'joins']] },
      { say: 'A traffic spike grows the queues. The autoscaler watches queue depth, not CPU, and adds a replica.', do: [['sub', 'r2', 'queue 30'], ['bad', 'r2'], ['on', 'r3'], ['link', 'gw', 'r3']] },
      { say: 'The new replica loads its weights, which takes minutes for big models, then takes traffic. That\'s why you keep warm capacity.', do: [['sub', 'r3', 'loading…'], ['wait', 1000], ['sub', 'r3', 'ready'], ['ok', 'r3'], ['go', 'gw', 'r3', 'prompt B'], ['clear', 'r2'], ['sub', 'r2', 'queue 8']] }
    ]
  }
},
{
  id: 'rag', track: 'ai', title: 'Retrieval-augmented generation (RAG)',
  lede: 'RAG lets a model answer from your own documents. Ahead of time you split documents into chunks, turn each chunk into an embedding vector and store it. At question time you find the closest chunks and put them in the prompt.',
  points: [
    'Chunking matters: around 300 to 800 tokens, a little overlap, split on headings where possible.',
    'Vector databases use approximate nearest neighbour indexes such as HNSW: OpenSearch, pgvector, Pinecone, or Amazon Bedrock Knowledge Bases.',
    'Hybrid search (keywords like BM25 plus vectors) and a reranker usually beat vectors alone.',
    'Filter by the user\'s permissions at retrieval time, keep the index fresh, and evaluate retrieval (recall@k) separately from answers (faithfulness, citations).'
  ],
  formulas: [
    { f: 'Vector storage ≈ chunks × dimensions × 4 bytes', ex: '1M chunks × 1,024 dims × 4 B ≈ 4 GB, before index overhead.' },
    { f: 'Chunks ≈ total tokens ÷ (chunk size − overlap)', ex: '10M tokens ÷ (500 − 50) ≈ 22,000 chunks.' },
    { f: 'Prompt tokens ≈ question + k × chunk size', ex: '50 + 5 × 500 = 2,550 tokens per question, all of it prefill.' }
  ],
  calc: {
    inputs: [
      { k: 'tok', label: 'Corpus size (M tokens)', v: 10 },
      { k: 'cs', label: 'Chunk size (tokens)', v: 500 },
      { k: 'ov', label: 'Overlap (tokens)', v: 50 },
      { k: 'dim', label: 'Embedding dims', v: 1024 },
      { k: 'k', label: 'Chunks per prompt (k)', v: 5 },
      { k: 'q', label: 'Question tokens', v: 50 }
    ],
    run: v => {
      const n = Math.ceil(v.tok * 1e6 / Math.max(1, v.cs - v.ov));
      return [['Chunks', fmt(n, 0)], ['Raw vector storage', fmt(n * v.dim * 4 / 1e9, 2) + ' GB'], ['Prompt tokens per question', fmt(v.q + v.k * v.cs, 0), 1]];
    }
  },
  interview: 'Most RAG failures are retrieval failures, so check whether the right chunk came back before blaming the model. Cover access control, freshness (a re-index pipeline), citations, and cost: more chunks means a bigger prefill. RAG suits fresh or private facts; fine-tuning suits style and format.',
  quiz: [
    { q: 'The answer is wrong but the right document exists. What do you check first?', a: ['Whether retrieval returned the right chunk', 'The GPU type', 'The temperature setting'], c: 0, why: 'If the chunk isn\'t in the prompt, the model can\'t use it.' },
    { q: 'Answering from policy documents that change every week: RAG or fine-tuning?', a: ['RAG', 'Fine-tuning', 'Neither'], c: 0, why: 'Re-indexing is cheap and immediate; retraining weekly isn\'t.' },
    { q: 'What does a reranker do?', a: ['Re-scores the top results with a stronger model and keeps the best', 'Splits documents into chunks', 'Stores the vectors'], c: 0, why: 'Cheap search finds candidates; the reranker orders them well.' }
  ],
  scene: {
    h: 265, alt: 'Documents chunked and embedded into a vector database, then a question retrieving chunks for an LLM',
    nodes: [
      { id: 'd', label: 'Docs', sub: 'PDFs, wiki', kind: 'doc', x: 55, y: 40, w: 90 },
      { id: 'ch', label: 'Chunker', sub: '500 tokens', x: 170, y: 40, w: 100 },
      { id: 'e', label: 'Embedder', sub: 'text → vector', x: 285, y: 40, w: 100 },
      { id: 'q', label: 'Question', kind: 'user', x: 55, y: 135, w: 96 },
      { id: 'v', label: 'Vector DB', sub: 'empty', kind: 'db', x: 285, y: 135, w: 100 },
      { id: 'rr', label: 'Reranker', x: 170, y: 135, w: 96 },
      { id: 'llm', label: 'LLM', sub: 'answers', x: 170, y: 225, w: 100 }
    ],
    links: [['d', 'ch'], ['ch', 'e'], ['e', 'v'], ['q', 'e'], ['v', 'rr'], ['rr', 'llm'], ['llm', 'q']],
    steps: [
      { say: 'Ingest: split documents into chunks of about 500 tokens, with a little overlap.', do: [['go', 'd', 'ch', 'policy.pdf'], ['sub', 'ch', '3,000 chunks']] },
      { say: 'Turn each chunk into an embedding, a vector where similar meanings land close together. Store it with its text.', do: [['go', 'ch', 'e', 'chunks'], ['go', 'e', 'v', 'vectors'], ['sub', 'v', '3,000 vectors']] },
      { say: 'At question time, embed the question with the same model.', do: [['go', 'q', 'e', 'expense wifi?']] },
      { say: 'Find the nearest vectors, filtered to what this user may see.', do: [['go', 'e', 'v', 'query vector'], ['pulse', 'v'], ['go', 'v', 'rr', 'top 20']] },
      { say: 'A reranker re-scores the 20 candidates and keeps the best 5.', do: [['sub', 'rr', 'keep 5'], ['go', 'rr', 'llm', '5 chunks']] },
      { say: 'The LLM answers from those chunks and cites them. If retrieval missed, no prompt trick will save it.', do: [['go', 'q', 'llm', 'question'], ['ret', 'llm', 'q', 'Yes, see p.4'], ['ok', 'q']] }
    ]
  }
}

];
