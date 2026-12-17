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
  { id: 'ai', name: 'AI inference systems' },
  { id: 'aisec', name: 'Securing LLM apps' },
  { id: 'design', name: 'Design walkthroughs' }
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
  'Consistent hashing in depth', 'Search with inverted indexes (OpenSearch)', 'Object storage and presigned URLs',
  'Unique ID generation (Snowflake, ULID)', 'Bloom filters and probabilistic data structures', 'gRPC and protobuf',
  'Blue-green and canary releases', 'Kubernetes NetworkPolicy', 'Pod scheduling: affinity, taints and topology spread',
  'Karpenter and cluster autoscaling', 'GitOps with Argo CD', 'Semantic caching for LLMs', 'LLM evals in CI',
  'Design walkthrough: rate limiter service', 'Design walkthrough: LLM inference platform'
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
{
  id: 'realtime', track: 'edge', title: 'Real-time: WebSockets, SSE and polling',
  lede: 'Chat, live scores, notifications and streamed LLM answers all need the server to push data as soon as it exists. You can poll, hold requests open, stream events one way, or keep a two-way socket. Each open connection is state, and that changes how you scale.',
  points: [
    'Short polling asks every few seconds and mostly gets empty answers. Long polling holds each request open until there is news or a timeout, then the client asks again at once. Both work through any proxy.',
    'Server-sent events (SSE) stream from server to client over ordinary HTTP with the text/event-stream type. The browser\'s EventSource reconnects by itself and sends Last-Event-ID, so the server can resume. It fits feeds, notifications and LLM token streaming.',
    'WebSockets start as an HTTP request with an Upgrade header and then carry messages both ways. They fit chat, games and shared editing. A server\'s limit becomes open connections and memory, not requests per second.',
    'Behind a load balancer: raise idle timeouts (an AWS ALB closes idle connections after 60 seconds by default), send heartbeats, drain servers before deploys, and fan messages out through Redis pub/sub, NATS or Kafka so any server can reach any user. Clients reconnect with backoff and jitter.'
  ],
  formulas: [
    { f: 'Servers = peak open connections ÷ connections per server', ex: '1M users online ÷ 50,000 per server (from a load test) = 20 servers, plus spares.' },
    { f: 'Memory ≈ connections × memory per connection', ex: '50,000 × 20 KB ≈ 1 GB per server, before message buffers.' },
    { f: 'Heartbeats per second = connections ÷ ping interval', ex: '1M connections pinging every 30 s ≈ 33,000 pings a second.' },
    { f: 'Pushes per second = messages in × average audience', ex: '1,000 messages a second into rooms of 50 = 50,000 pushes a second.' }
  ],
  calc: {
    inputs: [
      { k: 'users', label: 'Users online at peak (thousands)', v: 1000 },
      { k: 'per', label: 'Connections one server holds', v: 50000 },
      { k: 'kb', label: 'Memory per connection (KB)', v: 20 },
      { k: 'ping', label: 'Heartbeat interval (s)', v: 30 },
      { k: 'spare', label: 'Spare servers', v: 2 }
    ],
    run: v => {
      const conns = v.users * 1000;
      const servers = Math.ceil(conns / Math.max(1, v.per));
      return [['Open connections', fmt(conns, 0)], ['Servers for peak', fmt(servers, 0)],
        ['Servers with spares', fmt(servers + v.spare, 0), 1],
        ['Memory per full server (GB)', fmt(v.per * v.kb / 1e6, 2), 1],
        ['Heartbeats per second', fmt(conns / Math.max(1, v.ping), 0)]];
    }
  },
  interview: 'Pick the simplest thing that fits: SSE for one-way updates, WebSockets for two-way traffic, plain polling when updates are rare. Then show you know a connection is state: size servers by open connections and memory, fan out through pub/sub so no sticky sessions are needed, and plan for reconnect storms with backoff, jitter and resume from the last event id.',
  quiz: [
    { q: 'An app streams LLM tokens to the browser, one way only. The simplest fit is...', a: ['Server-sent events', 'Short polling', 'A WebSocket per token'], c: 0, why: 'SSE is one-way server push over plain HTTP, and EventSource reconnects by itself.' },
    { q: 'Alice is connected to gateway 1 and Bob to gateway 3. How does Bob get Alice\'s message?', a: ['Gateways share a pub/sub channel, and gateway 3 pushes it to Bob', 'The load balancer must make them sticky to one server', 'Bob polls gateway 1'], c: 0, why: 'Every gateway subscribes to the room\'s channel, so it doesn\'t matter where each user landed.' },
    { q: 'After a deploy, 200,000 clients reconnect in the same second. What helps most?', a: ['Exponential backoff with random jitter on reconnect', 'Shorter heartbeats', 'Bigger messages'], c: 0, why: 'Jitter spreads the reconnects out so the new servers aren\'t flattened.' }
  ],
  scene: {
    h: 280, alt: 'Two users on different gateway servers, with Redis pub/sub fanning messages out and a reconnect that resumes from the last event id',
    nodes: [
      { id: 'u1', label: 'Alice', sub: 'polling', kind: 'user', x: 48, y: 45, w: 84 },
      { id: 'u2', label: 'Bob', sub: 'offline', kind: 'user', x: 48, y: 175, w: 84 },
      { id: 'g1', label: 'Gateway 1', sub: 'conns: 0', x: 170, y: 45, w: 100 },
      { id: 'g2', label: 'Gateway 2', sub: 'conns: 0', x: 170, y: 175, w: 100 },
      { id: 'r', label: 'Pub/sub', sub: 'Redis', x: 290, y: 110, w: 84 },
      { id: 'h', label: 'History', sub: 'last 1,000', kind: 'db', x: 290, y: 235, w: 90 }
    ],
    links: [['g1', 'r'], ['g2', 'r'], ['g1', 'h'], ['g2', 'h']],
    steps: [
      { say: 'Short polling: Alice asks every few seconds whether anything is new. Most answers are empty, and news waits for the next poll.', do: [['go', 'u1', 'g1', 'GET /new'], ['ret', 'g1', 'u1', 'nothing'], ['go', 'u1', 'g1', 'GET /new'], ['ret', 'g1', 'u1', 'nothing']] },
      { say: 'A WebSocket starts as an HTTP request with an Upgrade header. After 101 Switching Protocols, one connection stays open both ways.', do: [['go', 'u1', 'g1', 'Upgrade'], ['ret', 'g1', 'u1', '101'], ['hot', 'u1', 'g1'], ['sub', 'u1', 'socket open'], ['sub', 'g1', 'conns: 1']] },
      { say: 'Bob lands on Gateway 2. Both gateways subscribe to the room\'s channel, so it doesn\'t matter which server each user reached.', do: [['go', 'u2', 'g2', 'Upgrade'], ['ret', 'g2', 'u2', '101'], ['hot', 'u2', 'g2'], ['sub', 'u2', 'socket open'], ['sub', 'g2', 'conns: 1'], ['go', 'g1', 'r', 'SUB room:7'], ['&go', 'g2', 'r', 'SUB room:7'], ['sub', 'r', 'room:7, 2 subs']] },
      { say: 'Alice sends a message. Gateway 1 saves it and publishes it. Redis fans it out to every subscribed gateway, and Gateway 2 pushes it to Bob.', do: [['go', 'u1', 'g1', 'hi (#42)'], ['go', 'g1', 'h', 'save #42'], ['go', 'g1', 'r', 'PUB #42'], ['ret', 'r', 'g1', '#42'], ['&ret', 'r', 'g2', '#42'], ['go', 'g2', 'u2', '#42'], ['sub', 'u2', 'last seen #42']] },
      { say: 'Gateway 2 is drained for a deploy. It takes no new connections and closes Bob\'s socket. Bob misses #43 while he waits a random backoff.', do: [['sub', 'g2', 'draining'], ['dim', 'g2'], ['ret', 'g2', 'u2', 'close'], ['unlink', 'u2', 'g2'], ['sub', 'u2', 'retry in 1.3 s'], ['go', 'u1', 'g1', '#43'], ['go', 'g1', 'h', 'save #43'], ['go', 'g1', 'r', 'PUB #43']] },
      { say: 'Bob reconnects to Gateway 1 and sends the last event id he saw. It replays #43 from history, then he is live again.', do: [['link', 'u2', 'g1'], ['go', 'u2', 'g1', 'last id 42'], ['go', 'g1', 'h', 'after 42?'], ['ret', 'h', 'g1', '#43'], ['ret', 'g1', 'u2', '#43'], ['hot', 'u2', 'g1'], ['sub', 'g1', 'conns: 2'], ['sub', 'u2', 'last seen #43'], ['ok', 'u2']] }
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
{
  id: 'encryption-kms', track: 'identity', title: 'Encryption and key management',
  lede: 'Encrypting data is the easy part; protecting the keys is the real job. A key management service (KMS) holds the master keys, decides who may use them and logs every use, while your app encrypts the data itself with short-lived data keys.',
  points: [
    'In transit means TLS on every network hop. At rest means disks, snapshots and backups are encrypted. You need both, and neither stops a caller who already has legitimate access, which is why access control matters as much.',
    'Envelope encryption: a fresh data key encrypts the data, and a KMS key that never leaves the KMS encrypts the data key. You store the wrapped data key next to the data. Only small keys travel to KMS, and rotating the KMS key doesn\'t mean re-encrypting every object.',
    'Least privilege on keys: the key policy and IAM decide which roles may call Decrypt, and every call lands in an audit log such as CloudTrail. Separate keys per service or tenant limit what one leaked role can read. AWS KMS can rotate key material automatically, once a year by default.',
    'App secrets belong in AWS Secrets Manager or HashiCorp Vault, which encrypt, audit and can rotate them. Kubernetes Secrets are only base64 encoded, so turn on etcd encryption at rest and tight RBAC. User passwords are never encrypted: store a slow salted hash (argon2id, bcrypt or scrypt).'
  ],
  formulas: [
    { f: 'Ciphertext stored = encrypt(data, data key) + encrypt(data key, KMS key)', ex: 'One GenerateDataKey call per object or batch; one Decrypt call to read it back.' },
    { f: 'Objects a leaked key exposes = everything under that key', ex: 'One key per tenant means one leak exposes one tenant, not all of them.' }
  ],
  interview: 'Walk through envelope encryption with its two calls, GenerateDataKey and Decrypt, and explain why the master key never leaves KMS. Then cover who may use each key, audit logs, rotation, and where app secrets live. Interviewers often check that you hash passwords instead of encrypting them and that you know base64 is not encryption.',
  quiz: [
    { q: 'In envelope encryption, what does the KMS key encrypt?', a: ['The data key', 'The whole file', 'The TLS session'], c: 0, why: 'The data key encrypts the data locally. The KMS key only wraps that small data key.' },
    { q: 'A Kubernetes Secret holds cGFzc3dvcmQ=. Is the value protected?', a: ['No, base64 is encoding, anyone can decode it', 'Yes, it is AES encrypted', 'Only inside the pod'], c: 0, why: 'base64 is reversible by anyone. Protection comes from etcd encryption at rest and RBAC.' },
    { q: 'How should a service store user passwords?', a: ['A slow salted hash such as argon2id or bcrypt', 'AES encrypted with a KMS key', 'base64 encoded'], c: 0, why: 'Anything encrypted can be decrypted by whoever gets the key. A slow hash can only be checked, not reversed.' }
  ],
  scene: {
    h: 280, alt: 'An app asking KMS for a data key, encrypting a file, storing it, a thief failing to decrypt it, and the app decrypting it with an audited call',
    nodes: [
      { id: 'app', label: 'App', sub: 'role: orders', x: 60, y: 45, w: 104 },
      { id: 'kms', label: 'KMS', sub: 'key never leaves', x: 268, y: 45, w: 124 },
      { id: 's', label: 'Storage', sub: 'S3 / disk', kind: 'db', x: 60, y: 165, w: 104 },
      { id: 'log', label: 'Audit log', sub: 'CloudTrail', kind: 'doc', x: 268, y: 140, w: 110, hidden: true },
      { id: 'x', label: 'Thief', sub: 'copied a disk', kind: 'user', x: 158, y: 240, w: 110, hidden: true },
      { id: 'pw', label: 'Passwords', sub: 'argon2id hashes', kind: 'db', x: 275, y: 240, w: 110, hidden: true }
    ],
    links: [['app', 'kms'], ['app', 's']],
    steps: [
      { say: 'To store a file, the app calls GenerateDataKey. KMS returns a new data key twice: in plain form, and wrapped by a KMS key that stays inside KMS.', do: [['go', 'app', 'kms', 'GenerateDataKey'], ['pulse', 'kms'], ['ret', 'kms', 'app', 'plain + wrapped'], ['sub', 'app', 'has data key']] },
      { say: 'The app encrypts the file locally with AES-256-GCM, drops the plain data key from memory, and stores the ciphertext with the wrapped key.', do: [['sub', 'app', 'AES-GCM encrypt'], ['wait', 600], ['sub', 'app', 'plain key wiped'], ['go', 'app', 's', 'ciphertext + wrapped'], ['sub', 's', 'ct + wrapped key']] },
      { say: 'Someone copies the disk. To read it they need KMS to unwrap the key, and their identity has no permission, so all they hold is ciphertext.', do: [['on', 'x'], ['link', 's', 'x'], ['ret', 's', 'x', 'disk copy'], ['no', 'x', 'kms', 'Decrypt'], ['bad', 'x'], ['sub', 'x', 'unreadable']] },
      { say: 'The app reads the file and sends only the wrapped key to KMS. The key policy allows this role, KMS logs the call and returns the data key.', do: [['dim', 'x'], ['on', 'log'], ['link', 'kms', 'log'], ['go', 'app', 's', 'GET'], ['ret', 's', 'app', 'ct + wrapped'], ['go', 'app', 'kms', 'Decrypt(wrapped)'], ['sub', 'kms', 'policy: allowed'], ['go', 'kms', 'log', 'orders read'], ['ret', 'kms', 'app', 'data key'], ['sub', 'app', 'file decrypted'], ['ok', 'app']] },
      { say: 'Rotation adds new key material to the same KMS key. New data keys use the new version, and old wrapped keys still decrypt.', do: [['clear', 'app'], ['sub', 'kms', 'v1, v2 (current)'], ['pulse', 'kms'], ['go', 'app', 'kms', 'GenerateDataKey'], ['ret', 'kms', 'app', 'wrapped by v2']] },
      { say: 'Passwords are different. Store a slow salted hash, never an encrypted copy. At login, hash the attempt with the same salt and compare.', do: [['on', 'pw'], ['link', 'app', 'pw'], ['go', 'app', 'pw', 'get salt + hash'], ['ret', 'pw', 'app', 'salt, hash'], ['sub', 'app', 'hash(attempt)'], ['ok', 'pw'], ['sub', 'app', 'hashes match']] }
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
  id: 'redis', track: 'data', title: 'Redis in practice',
  lede: 'Redis is an in-memory data structure server. It is far more than a cache: its strings, hashes, sorted sets and streams cover sessions, leaderboards, rate limits, locks and light queues, all answered in well under a millisecond.',
  points: [
    'Pick the structure for the job: strings for cached blobs and counters (INCR), hashes for objects like a session, sorted sets for leaderboards and sliding-window rate limits, streams for queues with consumer groups, pub/sub for fire-and-forget fan-out.',
    'Commands run one at a time on a single main thread, so each command (and each Lua script or MULTI block) is atomic. The flip side: one slow command such as KEYS * or deleting a huge key blocks everyone. Use SCAN and UNLINK.',
    'Set a TTL on cache keys and a maxmemory-policy. The default is noeviction, which rejects writes when memory is full; a pure cache usually wants allkeys-lru or allkeys-lfu.',
    'Durability is a choice: RDB snapshots, an AOF log (fsync every second by default) or both. Replication is asynchronous, Sentinel handles failover, and Redis Cluster splits keys over 16,384 hash slots.'
  ],
  formulas: [
    { f: 'Memory ≈ keys × (key bytes + value bytes + ~50 to 70 bytes overhead)', ex: '100M keys × (20 + 100 + 60) B ≈ 18 GB, before replicas and headroom.' },
    { f: 'Hash slot = CRC16(key) mod 16,384', ex: 'Keys sharing a {hash tag}, like {user:42}:cart and {user:42}:profile, land in the same slot, so multi-key commands work.' },
    { f: 'Cluster nodes = memory with headroom ÷ usable memory per node', ex: '18 GB × 1.3 ÷ 6 GB ≈ 4 primaries, each with a replica.' }
  ],
  calc: {
    inputs: [
      { k: 'keys', label: 'Keys (millions)', v: 100 },
      { k: 'kb', label: 'Key size (bytes)', v: 20 },
      { k: 'vb', label: 'Value size (bytes)', v: 100 },
      { k: 'oh', label: 'Overhead per key (bytes)', v: 60 },
      { k: 'head', label: 'Headroom for fork and fragmentation (%)', v: 30 },
      { k: 'node', label: 'Usable memory per node (GB)', v: 6 },
      { k: 'rep', label: 'Replicas per primary', v: 1 }
    ],
    run: v => {
      const raw = v.keys * 1e6 * (v.kb + v.vb + v.oh) / 1e9;
      const withHead = raw * (1 + v.head / 100);
      const prim = Math.max(1, Math.ceil(withHead / v.node));
      return [['Data in memory (GB)', fmt(raw, 1)], ['With headroom (GB)', fmt(withHead, 1)],
        ['Primaries needed', fmt(prim, 0), 1], ['Total nodes with replicas', fmt(prim * (1 + v.rep), 0), 1],
        ['Keys per hash slot (avg)', fmt(v.keys * 1e6 / 16384, 0)]];
    }
  },
  interview: 'Name the data structure for each use (sorted set for the leaderboard, INCR with a TTL for a rate limit) and say what happens when memory fills up or the primary dies. Mention hot keys and big keys, and that a Redis lock is only safe with fencing tokens because replication is asynchronous and clients can pause.',
  quiz: [
    { q: 'Many app servers INCR the same counter at once. Why is no lock needed?', a: ['Redis runs commands one at a time, so each INCR is atomic', 'Redis retries lost updates', 'INCR is only sent to replicas'], c: 0, why: 'The single main thread executes one command after another, so two INCRs can never interleave.' },
    { q: 'A pure cache fills up and writes start failing with OOM errors. The likely setting is...', a: ['maxmemory-policy noeviction', 'appendfsync always', 'cluster-enabled yes'], c: 0, why: 'noeviction is the default and refuses writes when full. allkeys-lru or allkeys-lfu would evict old keys instead.' },
    { q: 'A lock holder pauses for a long GC, its lock TTL expires and another client takes the lock. What keeps the data safe?', a: ['A fencing token the storage checks on every write', 'A longer TTL', 'Using Redlock with 5 nodes'], c: 0, why: 'Timing alone cannot stop a paused client. The storage rejects writes carrying an older token than one it has already seen.' }
  ],
  scene: {
    h: 260, alt: 'Two app servers using Redis for a counter and a leaderboard, eviction, persistence to disk, a replica and Sentinel failover',
    nodes: [
      { id: 'a1', label: 'App 1', x: 50, y: 40, w: 76 },
      { id: 'a2', label: 'App 2', x: 50, y: 150, w: 76 },
      { id: 'r', label: 'Redis', sub: 'one thread', x: 185, y: 95, w: 120 },
      { id: 'disk', label: 'Disk', sub: 'empty', kind: 'db', x: 298, y: 40, w: 76 },
      { id: 'rep', label: 'Replica', sub: 'idle', kind: 'db', x: 185, y: 220, w: 100 },
      { id: 'sen', label: 'Sentinels', sub: '3, quorum 2', x: 298, y: 160, w: 80, hidden: true }
    ],
    links: [['a1', 'r'], ['a2', 'r'], ['r', 'disk'], ['r', 'rep']],
    steps: [
      { say: 'Two app servers send INCR on the same rate-limit key at the same moment. Redis runs commands one at a time, so the count is exactly 2.', do: [['go', 'a1', 'r', 'INCR rl:ip9'], ['&go', 'a2', 'r', 'INCR rl:ip9'], ['sub', 'r', 'rl:ip9 = 2'], ['ret', 'r', 'a1', '1'], ['&ret', 'r', 'a2', '2']] },
      { say: 'A sorted set keeps members ordered by score. ZINCRBY adds points, and reading the top 3 is a fast range query.', do: [['go', 'a1', 'r', 'ZINCRBY +50'], ['sub', 'r', 'zset scores'], ['go', 'a2', 'r', 'top 3?'], ['ret', 'r', 'a2', 'nina, sam, li']] },
      { say: 'Memory reaches maxmemory. With allkeys-lru, Redis evicts keys that were used least recently. With the default noeviction, this write would fail.', do: [['go', 'a1', 'r', 'SET sess:7'], ['bad', 'r'], ['sub', 'r', 'maxmemory hit'], ['wait', 500], ['clear', 'r'], ['sub', 'r', 'evicted cold key'], ['ok', 'r']] },
      { say: 'Writes are appended to the AOF and flushed once a second by default. RDB snapshots save the whole dataset now and then, so a restart can reload.', do: [['clear', 'r'], ['go', 'r', 'disk', 'AOF append'], ['sub', 'disk', 'AOF, fsync 1s'], ['go', 'r', 'disk', 'RDB snapshot'], ['sub', 'disk', 'AOF + RDB'], ['ok', 'disk']] },
      { say: 'A replica copies every write, asynchronously. Three Sentinels watch the primary and need a quorum of 2 to agree it is down.', do: [['clear', 'disk'], ['go', 'r', 'rep', 'write stream'], ['sub', 'rep', 'async copy'], ['on', 'sen'], ['link', 'sen', 'r'], ['link', 'sen', 'rep'], ['go', 'sen', 'r', 'PING'], ['ret', 'r', 'sen', 'PONG']] },
      { say: 'The primary dies. Sentinels promote the replica and clients ask them for the new address. Writes not yet copied are lost.', do: [['bad', 'r'], ['sub', 'r', 'down'], ['no', 'sen', 'r', 'PING'], ['go', 'sen', 'rep', 'promote'], ['label', 'rep', 'Primary'], ['sub', 'rep', 'promoted'], ['ok', 'rep'], ['link', 'a1', 'rep'], ['go', 'a1', 'rep', 'SET']] }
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
  id: 'postgres', track: 'data', title: 'PostgreSQL: transactions, MVCC and WAL',
  lede: 'PostgreSQL keeps many versions of each row so readers never wait for writers, and it writes every change to a log before anything else. Those two ideas, MVCC and the WAL, explain its isolation levels, VACUUM, crash recovery and replication.',
  points: [
    'Isolation levels: read committed (the default) gives each statement a fresh snapshot, so a second read can see new data. Repeatable read pins one snapshot for the whole transaction. Serializable adds checks and aborts one transaction when the result could not have happened in some serial order.',
    'An UPDATE writes a new row version and leaves the old one behind. Old versions that no transaction can still see are dead, and VACUUM (usually autovacuum) reclaims them. Long-open transactions hold dead rows back and cause bloat.',
    'Every change goes to the write-ahead log first. A commit returns once its WAL record is flushed to disk; data pages are written later at checkpoints. After a crash, Postgres replays the WAL, and standbys stay current by streaming it.',
    'Each connection is a separate server process, and max_connections defaults to 100. Put PgBouncer or RDS Proxy in front, and size the pool with Little\'s law rather than per app pod.'
  ],
  formulas: [
    { f: 'Busy connections = transactions per second × average transaction time', ex: '2,000 per second × 0.005 s = 10 connections busy on average.' },
    { f: 'Connections without a pooler = app pods × pool size per pod', ex: '40 pods × 10 = 400 server processes, most of them idle.' }
  ],
  calc: {
    inputs: [
      { k: 'tps', label: 'Transactions per second at peak', v: 2000 },
      { k: 'ms', label: 'Average transaction time (ms)', v: 5 },
      { k: 'head', label: 'Headroom multiplier', v: 2 },
      { k: 'pods', label: 'App pods', v: 40 },
      { k: 'per', label: 'Pool size per pod', v: 10 }
    ],
    run: v => {
      const busy = v.tps * v.ms / 1000;
      const pool = Math.ceil(busy * v.head);
      const direct = v.pods * v.per;
      return [['Busy connections (average)', fmt(busy, 1)], ['Server pool behind PgBouncer', fmt(pool, 0), 1],
        ['Connections if every pod connects directly', fmt(direct, 0)], ['Direct ÷ pooled', fmt(direct / Math.max(pool, 1), 1) + '×']];
    }
  },
  interview: 'Say which isolation level you need and why, using a concrete anomaly such as a lost update or write skew, and how you handle serialization failures (retry the transaction). Show you know that Postgres scales a long way with a bigger instance, read replicas, partitioning and a connection pooler before you need sharding or another database.',
  quiz: [
    { q: 'What is PostgreSQL\'s default isolation level?', a: ['Read committed', 'Repeatable read', 'Serializable'], c: 0, why: 'Each statement sees data committed before it began, so two reads in one transaction can differ.' },
    { q: 'Why does PostgreSQL need VACUUM?', a: ['UPDATE and DELETE leave old row versions behind', 'To rebuild the WAL', 'To refresh statistics only'], c: 0, why: 'MVCC keeps old versions for running snapshots. Once nobody can see them, VACUUM frees the space.' },
    { q: 'Two transactions each read a balance of 100 and each write back balance minus 50. Under read committed, what stops the lost update?', a: ['SELECT ... FOR UPDATE, or UPDATE bal = bal - 50', 'A bigger connection pool', 'Nothing can'], c: 0, why: 'The row lock makes the second transaction wait and read the new value; a single UPDATE re-reads the latest row itself.' }
  ],
  scene: {
    h: 260, alt: 'Two transactions reading and updating one row while Postgres keeps row versions, writes the WAL and streams it to a standby',
    nodes: [
      { id: 'ta', label: 'Tx A', kind: 'user', x: 55, y: 40, w: 90 },
      { id: 'tb', label: 'Tx B', kind: 'user', x: 55, y: 220, w: 90 },
      { id: 'v1', label: 'Row v1', sub: 'bal 100', x: 180, y: 85, w: 110 },
      { id: 'v2', label: 'Row v2', sub: 'bal 80, xmin A', x: 180, y: 165, w: 110, hidden: true },
      { id: 'wal', label: 'WAL', sub: 'on disk', kind: 'doc', x: 295, y: 45, w: 80 },
      { id: 'sb', label: 'Standby', sub: 'waiting', kind: 'db', x: 295, y: 215, w: 80, hidden: true }
    ],
    links: [['ta', 'v1'], ['tb', 'v1'], ['ta', 'wal']],
    steps: [
      { say: 'Tx A runs UPDATE to set the balance to 80. Postgres does not overwrite the row: it writes a new version and marks the old one as replaced by A.', do: [['go', 'ta', 'v1', 'UPDATE 80'], ['sub', 'v1', 'bal 100, xmax A'], ['on', 'v2'], ['link', 'v1', 'v2']] },
      { say: 'Tx B reads at the same time. A has not committed, so B\'s snapshot still shows version 1. Readers never wait for writers.', do: [['go', 'tb', 'v1', 'SELECT'], ['ret', 'v1', 'tb', 'bal 100']] },
      { say: 'A commits. The commit record goes into the WAL and is flushed to disk before A hears OK. Data pages are written later.', do: [['go', 'ta', 'wal', 'COMMIT'], ['sub', 'wal', 'flushed'], ['ok', 'wal'], ['ret', 'wal', 'ta', 'COMMIT OK']] },
      { say: 'Under read committed, B\'s next statement gets a new snapshot and sees 80: a non-repeatable read. Under repeatable read it would still see 100.', do: [['clear', 'wal'], ['link', 'tb', 'v2'], ['go', 'tb', 'v2', 'SELECT'], ['ret', 'v2', 'tb', 'bal 80'], ['hl', 'v2'], ['sub', 'tb', 'read committed']] },
      { say: 'B and A both use SELECT ... FOR UPDATE. B gets the row lock first, so A waits until B updates and commits, then reads the new balance.', do: [['clear', 'v2'], ['go', 'tb', 'v2', 'FOR UPDATE'], ['sub', 'v2', 'locked by B'], ['link', 'ta', 'v2'], ['go', 'ta', 'v2', 'FOR UPDATE'], ['bad', 'ta'], ['sub', 'ta', 'waiting'], ['go', 'tb', 'v2', 'bal 30, COMMIT'], ['label', 'v2', 'Row v3'], ['sub', 'v2', 'bal 30'], ['clear', 'ta'], ['sub', 'ta', 'sees 30'], ['ret', 'v2', 'ta', 'bal 30']] },
      { say: 'Version 1 is now dead because no snapshot needs it, and VACUUM frees its space. The same WAL streams to a standby, which replays it.', do: [['dim', 'v1'], ['sub', 'v1', 'dead, vacuumed'], ['on', 'sb'], ['link', 'wal', 'sb'], ['go', 'wal', 'sb', 'WAL stream'], ['sub', 'sb', 'replayed'], ['ok', 'sb']] }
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
  id: 'consensus', track: 'data', title: 'Consensus and leader election',
  lede: 'Some jobs must have exactly one owner at a time: one primary database, one scheduler, one holder of a lock. Consensus lets a group of machines agree on that owner and on the order of changes, even when some of them crash or the network splits.',
  points: [
    'Two nodes that both believe they lead is called split brain. Both accept writes, and the data drifts apart or gets corrupted. Majority voting prevents it, because two groups can\'t both hold a majority.',
    'Raft splits time into numbered terms. A follower that hears no heartbeat before its random election timeout runs out becomes a candidate, votes for itself and asks the others. A majority of votes makes it leader for that term, and each node votes once per term.',
    'The leader appends each change to its log and sends it to the followers. An entry is committed once it is stored on a majority, so a minority on the wrong side of a network split can\'t commit anything.',
    'Don\'t build this yourself. etcd (Raft) and ZooKeeper (ZAB) give you leases, locks and watches; Kubernetes controllers elect a leader with a Lease object. Add fencing tokens so storage refuses writes from a leader that has been replaced.'
  ],
  formulas: [
    { f: 'Majority (quorum) = floor(N ÷ 2) + 1', ex: '3 nodes need 2 votes; 5 nodes need 3.' },
    { f: 'Nodes to survive f failures = 2f + 1', ex: 'Survive 1 failure with 3 nodes, 2 failures with 5.' },
    { f: 'Failures tolerated = N − majority', ex: '4 nodes need 3, so they still survive only 1. Even sizes add cost, not safety.' }
  ],
  calc: {
    inputs: [
      { k: 'n', label: 'Nodes in the cluster', v: 5 },
      { k: 'down', label: 'Nodes down or cut off', v: 2 }
    ],
    run: v => {
      const n = Math.max(1, Math.floor(v.n)), down = Math.max(0, Math.floor(v.down));
      const maj = Math.floor(n / 2) + 1, tol = n - maj, up = Math.max(0, n - down);
      return [['Majority needed', fmt(maj, 0)], ['Failures it survives', fmt(tol, 0), 1],
        ['Nodes still up', fmt(up, 0)], ['Can elect and commit?', up >= maj ? 'yes' : 'no, read-only or down', 1]];
    }
  },
  interview: 'Say you would use etcd, ZooKeeper, a Kubernetes Lease or a managed lock service rather than write your own consensus. Explain majority quorums and why clusters have 3 or 5 members. Then point out that a lease alone isn\'t enough when a paused leader can wake up, which is why storage should check fencing tokens.',
  quiz: [
    { q: 'How many node failures can a 4-node Raft cluster survive?', a: ['1', '2', '3'], c: 0, why: 'A majority of 4 is 3, so only 1 node can be lost, the same as with 3 nodes.' },
    { q: 'A network split leaves 2 nodes on one side and 3 on the other. Which side can elect a leader?', a: ['The side with 3', 'The side with 2', 'Both sides'], c: 0, why: 'Only the side with a majority (3 of 5) can win an election or commit writes.' },
    { q: 'Why give each new leader a higher fencing token?', a: ['So storage can reject writes from an old leader that woke up late', 'To make elections faster', 'To encrypt the log'], c: 0, why: 'A leader paused by garbage collection or a slow disk may not know it was replaced. Storage keeps the highest token it has seen and refuses lower ones.' }
  ],
  scene: {
    h: 270, alt: 'Three Raft nodes: the leader crashes, a follower wins an election, replicates a write to a majority, and an old leader is fenced off by storage',
    nodes: [
      { id: 'c', label: 'Client', kind: 'user', x: 50, y: 45, w: 80 },
      { id: 'a', label: 'Node A', sub: 'leader, term 1', x: 195, y: 45, w: 124 },
      { id: 'b', label: 'Node B', sub: 'follower', x: 95, y: 150, w: 120 },
      { id: 'd', label: 'Node C', sub: 'follower', x: 260, y: 150, w: 120 },
      { id: 's', label: 'Storage', sub: 'max token 1', kind: 'db', x: 180, y: 238, w: 120, hidden: true }
    ],
    links: [['c', 'a'], ['a', 'b'], ['a', 'd'], ['b', 'd']],
    steps: [
      { say: 'Node A leads in term 1. It sends regular heartbeats, so the followers know it is alive and don\'t start an election.', do: [['hl', 'a'], ['go', 'a', 'b', 'heartbeat'], ['&go', 'a', 'd', 'heartbeat'], ['go', 'a', 'b', 'heartbeat'], ['&go', 'a', 'd', 'heartbeat']] },
      { say: 'A crashes. Each follower waits a random timeout. B\'s runs out first, so B becomes a candidate for term 2.', do: [['bad', 'a'], ['sub', 'a', 'down'], ['unlink', 'c', 'a'], ['sub', 'b', 'timeout 160 ms'], ['sub', 'd', 'timeout 270 ms'], ['wait', 700], ['sub', 'b', 'candidate, t2'], ['pulse', 'b']] },
      { say: 'B votes for itself and asks the others. A is down, but C grants its vote. 2 of 3 is a majority, so B leads term 2.', do: [['go', 'b', 'd', 'vote t2?'], ['&no', 'b', 'a', 'vote t2?'], ['ret', 'd', 'b', 'yes'], ['sub', 'd', 'follower, t2'], ['sub', 'b', 'leader, term 2'], ['ok', 'b']] },
      { say: 'The client sends a write to the new leader. B appends it to its log and sends it to the followers.', do: [['link', 'c', 'b'], ['go', 'c', 'b', 'x = 5'], ['sub', 'b', 'log: x=5 (new)'], ['go', 'b', 'd', 'append x=5'], ['&no', 'b', 'a', 'append']] },
      { say: 'C stores it and acknowledges. Now the entry is on 2 of 3 nodes, a majority, so it is committed and the client gets OK.', do: [['sub', 'd', 'log: x=5'], ['ret', 'd', 'b', 'ack'], ['sub', 'b', 'x=5 committed'], ['ret', 'b', 'c', 'OK'], ['ok', 'd']] },
      { say: 'A wakes up still thinking it leads term 1. Storage has seen token 2 from B, so A\'s write with token 1 is refused.', do: [['on', 's'], ['link', 'b', 's'], ['go', 'b', 's', 'write, token 2'], ['sub', 's', 'max token 2'], ['clear', 'a'], ['sub', 'a', 'thinks leader t1'], ['link', 'a', 's'], ['no', 'a', 's', 'token 1'], ['bad', 'a'], ['sub', 'a', 'steps down, t2']] }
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
{
  id: 'kafka', track: 'data', title: 'Kafka and event streaming',
  lede: 'Kafka is a durable, replicated log. Producers append events to partitions, each event gets an offset, and consumers read at their own pace and remember where they are. Events stay for the retention period whether or not anyone has read them.',
  points: [
    'A topic is split into partitions. Order is kept only within a partition, so choose the key (user id, account id) whose events must stay in order; the key\'s hash picks the partition.',
    'In a consumer group, each partition is read by exactly one consumer. More consumers than partitions leaves some idle, so the partition count caps parallelism. Separate groups each read every event.',
    'Durability: replication factor 3 with acks=all and min.insync.replicas=2 means an acknowledged write survives losing a broker. The idempotent producer (on by default in the Java client since Kafka 3.0) stops retries from writing duplicates.',
    'Committing offsets after processing gives at-least-once delivery. Kafka transactions give exactly-once for read, process and write inside Kafka, but side effects elsewhere (an email, a payment) still need idempotent consumers.'
  ],
  formulas: [
    { f: 'Partitions ≥ max(T ÷ producer rate per partition, T ÷ consumer rate per consumer)', ex: 'T = 200 MB/s, 20 MB/s per partition, 10 MB/s per consumer: max(10, 20) = 20 partitions.' },
    { f: 'Storage = write rate × retention × replication factor', ex: '50 MB/s × 604,800 s (7 days) × 3 ≈ 91 TB.' },
    { f: 'Consumer lag = latest offset − committed offset', ex: 'Lag that keeps growing means consumers are too slow: add consumers, up to the partition count.' }
  ],
  calc: {
    inputs: [
      { k: 't', label: 'Target throughput (MB/s)', v: 200 },
      { k: 'p', label: 'Producer rate per partition (MB/s)', v: 20 },
      { k: 'c', label: 'Consumer rate per consumer (MB/s)', v: 10 },
      { k: 'days', label: 'Retention (days)', v: 7 },
      { k: 'rf', label: 'Replication factor', v: 3 }
    ],
    run: v => {
      const byP = Math.ceil(v.t / v.p), byC = Math.ceil(v.t / v.c);
      const parts = Math.max(byP, byC);
      const tb = v.t * 86400 * v.days * v.rf / 1e6;
      return [['Partitions for producers', fmt(byP, 0)], ['Partitions for consumers', fmt(byC, 0)],
        ['Partitions needed', fmt(parts, 0), 1], ['Max useful consumers in one group', fmt(parts, 0)],
        ['Disk across brokers (TB)', fmt(tb, 1), 1]];
    }
  },
  interview: 'Start with the partition key and what ordering the product really needs, then size partitions from throughput. Say at-least-once plus idempotent consumers, explain what exactly-once covers and what it does not, and name consumer lag as the signal you alert and scale on.',
  quiz: [
    { q: 'A topic has 4 partitions and a consumer group has 6 consumers. What happens?', a: ['2 consumers sit idle', 'Each partition is split between consumers', 'Kafka adds 2 partitions'], c: 0, why: 'A partition goes to one consumer in a group, so only 4 can be busy.' },
    { q: 'Events for each bank account must be processed in order. What do you do?', a: ['Use the account id as the message key', 'Use one consumer for the whole topic', 'Turn on compression'], c: 0, why: 'Same key, same partition, and a partition is read in order.' },
    { q: 'Replication factor 3, min.insync.replicas=2, acks=all. Two brokers are down. A producer write...', a: ['Fails with a not-enough-replicas error', 'Succeeds on one replica', 'Is queued in ZooKeeper'], c: 0, why: 'Kafka refuses the write rather than accept it with less durability than you asked for.' }
  ],
  scene: {
    h: 270, alt: 'A producer writing keyed events to two partitions, replication, a consumer group, a crash and rebalance, an idle extra consumer and a replay',
    nodes: [
      { id: 'prod', label: 'Producer', sub: 'key = user', x: 55, y: 45, w: 90 },
      { id: 'fol', label: 'P0 replica', sub: 'follower', x: 55, y: 150, w: 96 },
      { id: 'an', label: 'Analytics', sub: 'new group', x: 55, y: 240, w: 96, hidden: true },
      { id: 'p0', label: 'Partition 0', sub: 'empty', x: 180, y: 45, w: 110 },
      { id: 'p1', label: 'Partition 1', sub: 'empty', x: 180, y: 135, w: 110 },
      { id: 'c1', label: 'Consumer 1', sub: 'group: billing', x: 292, y: 45, w: 90 },
      { id: 'c2', label: 'Consumer 2', sub: 'group: billing', x: 292, y: 135, w: 90 },
      { id: 'c3', label: 'Consumer 3', sub: 'joining', x: 292, y: 225, w: 90, hidden: true }
    ],
    links: [['prod', 'p0'], ['prod', 'p1'], ['p0', 'fol'], ['p0', 'c1'], ['p1', 'c2']],
    steps: [
      { say: 'The producer sends events keyed by user id. The key picks the partition, so both events for user 7 land in partition 0, in order.', do: [['go', 'prod', 'p0', 'user7 #1'], ['sub', 'p0', 'offset 0'], ['go', 'prod', 'p1', 'user9 #1'], ['sub', 'p1', 'offset 0'], ['go', 'prod', 'p0', 'user7 #2'], ['sub', 'p0', 'offsets 0, 1']] },
      { say: 'With acks=all, the leader acknowledges only after the in-sync replicas have the events. An acknowledged write survives losing this broker.', do: [['go', 'p0', 'fol', 'replicate'], ['sub', 'fol', 'has 0, 1'], ['ok', 'fol'], ['ret', 'fol', 'p0', 'in sync'], ['ret', 'p0', 'prod', 'ack']] },
      { say: 'In the billing group, each partition belongs to one consumer. Each reads in order and commits the next offset to read once it has done the work.', do: [['clear', 'fol'], ['go', 'p0', 'c1', 'offset 0'], ['&go', 'p1', 'c2', 'offset 0'], ['ret', 'c1', 'p0', 'commit 1'], ['&ret', 'c2', 'p1', 'commit 1'], ['sub', 'c1', 'owns P0'], ['sub', 'c2', 'owns P1']] },
      { say: 'Consumer 1 processes offset 1 but crashes before committing. The group rebalances and Consumer 2 restarts P0 from offset 1, so that event runs twice.', do: [['go', 'p0', 'c1', 'offset 1'], ['bad', 'c1'], ['sub', 'c1', 'crashed'], ['unlink', 'p0', 'c1'], ['link', 'p0', 'c2'], ['go', 'p0', 'c2', 'offset 1 again'], ['sub', 'c2', 'owns P0 + P1']] },
      { say: 'Traffic grows and lag climbs. A third consumer joins, but with only two partitions there is nothing for it to own, so it sits idle.', do: [['dim', 'c1'], ['sub', 'p0', 'lag rising'], ['sub', 'p1', 'lag rising'], ['on', 'c3'], ['sub', 'c3', 'idle'], ['dim', 'c3']] },
      { say: 'Events stay for the retention period, 7 days by default, even after they are read. A new analytics group replays both partitions from offset 0.', do: [['on', 'an'], ['link', 'p0', 'an'], ['link', 'p1', 'an'], ['go', 'p0', 'an', 'from 0'], ['&go', 'p1', 'an', 'from 0'], ['sub', 'an', 'replayed'], ['ok', 'an']] }
    ]
  }
},
{
  id: 'idempotency', track: 'data', title: 'Idempotency, outbox and sagas',
  lede: 'Networks time out and clients retry, so every important write will sometimes arrive twice. Idempotency keys make a retry return the first result, the outbox makes a database change and its event commit together, and sagas undo earlier steps when a later one fails.',
  points: [
    'Idempotency key: the client sends a unique key with the request and reuses it on retry. The server stores the key with the response and returns that same response for repeats. Insert the key first with a unique constraint so two concurrent copies cannot both run.',
    'Dual-write problem: writing the database and then publishing to a broker can fail in between, leaving one without the other. The transactional outbox writes the business row and an outbox row in one transaction; a relay or CDC tool such as Debezium publishes it later.',
    'The relay can publish the same event twice (it crashes after publishing, before marking it sent), so consumers must be idempotent too: keep processed event ids or use upserts and conditional writes.',
    'A saga is a chain of local transactions, each with a compensating action (refund, release stock, cancel order). Orchestration has one coordinator; choreography has services react to each other\'s events. Two-phase commit is avoided across services because it holds locks and blocks while any participant is unreachable.'
  ],
  formulas: [
    { f: 'Key store size ≈ writes per second × key retention (s) × bytes per stored response', ex: '500/s × 86,400 s × 1 KB ≈ 43 GB for keys kept one day.' }
  ],
  calc: {
    inputs: [
      { k: 'rps', label: 'Writes with keys per second', v: 500 },
      { k: 'hrs', label: 'Key retention (hours)', v: 24 },
      { k: 'kb', label: 'Stored response size (KB)', v: 1 }
    ],
    run: v => {
      const n = v.rps * v.hrs * 3600;
      return [['Keys stored at once', fmt(n, 0)], ['Store size (GB)', fmt(n * v.kb / 1e6, 1), 1]];
    }
  },
  interview: 'When a design has payments, orders or any retried write, say where duplicates come from and how the idempotency key is stored and checked. Then name the outbox for reliable events and a saga with compensations for multi-service workflows, and explain why you do not use distributed two-phase commit between services.',
  quiz: [
    { q: 'A client times out on POST /charge and retries. How do you avoid charging twice?', a: ['Reuse the same idempotency key so the server returns the stored result', 'Make the timeout longer', 'Retry with a new request id'], c: 0, why: 'The server sees the key again and replays the first response instead of charging again.' },
    { q: 'Why write an outbox row instead of publishing the event right after the database commit?', a: ['A crash between the two would lose the event', 'Brokers cannot take events from services', 'It makes the database faster'], c: 0, why: 'The outbox row commits in the same transaction as the business change, so the event cannot be lost; the relay publishes it later.' },
    { q: 'Payment succeeded, then reserving stock failed. In a saga you...', a: ['Run the compensating action: refund the payment', 'Roll back the payment database with 2PC', 'Retry the payment'], c: 0, why: 'Each committed step has an undo action, run when a later step fails.' }
  ],
  scene: {
    h: 260, alt: 'A retried request answered from an idempotency store, an order and outbox written together, a relay publishing to a broker, and a saga refunding a payment when stock runs out',
    nodes: [
      { id: 'cl', label: 'Client', kind: 'user', x: 50, y: 40, w: 80 },
      { id: 'api', label: 'Order svc', x: 170, y: 40, w: 96 },
      { id: 'ks', label: 'Idem keys', sub: 'empty', x: 288, y: 40, w: 96 },
      { id: 'rel', label: 'Relay', sub: 'polls outbox', x: 50, y: 135, w: 90, hidden: true },
      { id: 'db', label: 'Orders DB', sub: 'empty', kind: 'db', x: 170, y: 135, w: 110 },
      { id: 'pay', label: 'Payment', sub: 'idle', x: 288, y: 135, w: 96, hidden: true },
      { id: 'bro', label: 'Broker', sub: 'events', x: 50, y: 230, w: 90, hidden: true },
      { id: 'inv', label: 'Inventory', sub: 'idle', x: 288, y: 230, w: 96, hidden: true }
    ],
    links: [['cl', 'api'], ['api', 'ks'], ['api', 'db']],
    steps: [
      { say: 'The client sends POST /orders with Idempotency-Key k1. The service saves the key, creates order 77 and stores the response. The reply is lost on the way back.', do: [['go', 'cl', 'api', 'POST key k1'], ['go', 'api', 'ks', 'k1 started'], ['go', 'api', 'db', 'INSERT'], ['sub', 'db', 'order 77'], ['go', 'api', 'ks', 'k1 = 201'], ['sub', 'ks', 'k1: 201, #77'], ['no', 'api', 'cl', '201']] },
      { say: 'The client retries with the same key. The service finds k1 and returns the stored response. No second order is created.', do: [['go', 'cl', 'api', 'retry k1'], ['go', 'api', 'ks', 'k1?'], ['ret', 'ks', 'api', 'seen: 201'], ['hl', 'ks'], ['ret', 'api', 'cl', '201, #77'], ['ok', 'cl']] },
      { say: 'Publishing straight to a broker after the commit could be lost in a crash. Instead the order row and an outbox row commit in one transaction.', do: [['clear', 'ks'], ['clear', 'cl'], ['go', 'api', 'db', 'order + outbox'], ['sub', 'db', 'order + event'], ['ok', 'db']] },
      { say: 'A relay reads unsent outbox rows, publishes them and marks them sent. If it crashes before marking, it publishes again, so consumers dedupe by event id.', do: [['clear', 'db'], ['on', 'rel'], ['on', 'bro'], ['link', 'db', 'rel'], ['link', 'rel', 'bro'], ['ret', 'db', 'rel', 'OrderPlaced'], ['go', 'rel', 'bro', 'OrderPlaced'], ['ret', 'bro', 'rel', 'ack'], ['go', 'rel', 'db', 'mark sent'], ['sub', 'db', 'event sent']] },
      { say: 'Saga by choreography: Payment charges the card and emits Paid. Inventory reacts but the item is out of stock.', do: [['on', 'pay'], ['on', 'inv'], ['link', 'bro', 'pay'], ['link', 'bro', 'inv'], ['go', 'bro', 'pay', 'OrderPlaced'], ['sub', 'pay', 'charged $40'], ['ret', 'pay', 'bro', 'Paid'], ['go', 'bro', 'inv', 'Paid'], ['bad', 'inv'], ['sub', 'inv', 'out of stock']] },
      { say: 'Inventory emits OutOfStock. Payment runs its compensation and refunds; the order service cancels the order. No lock was held across services.', do: [['ret', 'inv', 'bro', 'OutOfStock'], ['go', 'bro', 'pay', 'OutOfStock'], ['sub', 'pay', 'refunded $40'], ['ok', 'pay'], ['link', 'bro', 'api'], ['go', 'bro', 'api', 'OutOfStock'], ['go', 'api', 'db', 'cancel 77'], ['sub', 'db', 'order cancelled']] }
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
  id: 'multi-region', track: 'scale', title: 'Multi-region and disaster recovery',
  lede: 'Zones protect you from a failed data centre. Regions protect you from losing a whole area, a bad deploy everywhere at once, or a cloud outage. Disaster recovery starts with two numbers: how much data you may lose and how long you may be down.',
  points: [
    'RPO (recovery point objective) is how much data you can afford to lose, measured as time. RTO (recovery time objective) is how long you can be down. Both come from the business, and every step closer to zero costs more.',
    'Four patterns, cheapest first: backup and restore (hours), pilot light (data copied, servers mostly off; tens of minutes), warm standby (a small copy running; minutes), and active-active (every region serves users; close to zero).',
    'Cross-region replication is almost always asynchronous, so a sudden failover loses whatever hadn\'t been copied yet. Traffic moves by DNS failover with health checks (Route 53) or a global load balancer, and DNS only moves as fast as its TTL.',
    'Active-active needs a rule for two writes to the same record: last-writer-wins (simple, silently drops one), CRDTs (merge safely for counters and sets), or a home region per user so each record has one writer. Data residency rules may pin some users to one region.'
  ],
  formulas: [
    { f: 'Data at risk ≈ write rate × replication lag', ex: '500 writes a second × 2 s lag ≈ 1,000 writes lost in a sudden failover.' },
    { f: 'RTO ≈ detect + decide + promote + DNS TTL + scale up', ex: '2 + 5 + 2 + 1 + 5 ≈ 15 minutes for a warm standby with a person approving.' },
    { f: 'Backup RPO ≤ time since the last good backup', ex: 'Nightly snapshots can lose up to 24 hours. Point-in-time restore narrows it to minutes.' }
  ],
  calc: {
    inputs: [
      { k: 'wps', label: 'Writes per second', v: 500 },
      { k: 'lag', label: 'Replication lag (s)', v: 2 },
      { k: 'det', label: 'Minutes to detect', v: 2 },
      { k: 'dec', label: 'Minutes to decide', v: 5 },
      { k: 'pro', label: 'Minutes to promote the database', v: 2 },
      { k: 'ttl', label: 'DNS TTL (s)', v: 60 },
      { k: 'up', label: 'Minutes to scale up', v: 5 }
    ],
    run: v => {
      const lost = v.wps * v.lag;
      const rto = v.det + v.dec + v.pro + v.ttl / 60 + v.up;
      return [['Writes at risk', fmt(lost, 0), 1], ['Effective RPO', fmt(v.lag, 1) + ' s'],
        ['Estimated RTO', fmt(rto, 1) + ' min', 1], ['Share spent deciding', fmt(v.dec / Math.max(rto, 0.001) * 100, 0) + '%']];
    }
  },
  interview: 'Ask for the RPO and RTO first, then pick the cheapest pattern that meets them. Be honest that async cross-region replication loses about one replication lag of writes in a real failover, and explain how you detect, decide, fail over and fail back. Interviewers like hearing that failover is practised regularly, not trusted on paper.',
  quiz: [
    { q: 'An RPO of 5 minutes means...', a: ['At most 5 minutes of data may be lost', 'Recovery must finish in 5 minutes', 'Backups run every 5 hours'], c: 0, why: 'RPO is about data loss; RTO is about downtime.' },
    { q: '200 writes a second with 3 seconds of replication lag. Roughly how many writes are at risk?', a: ['600', '67', '203'], c: 0, why: 'Data at risk ≈ write rate × lag = 200 × 3.' },
    { q: 'Two regions accept writes to the same record. Which rule can silently drop one of the updates?', a: ['Last-writer-wins', 'A home region per user', 'A CRDT counter'], c: 0, why: 'Last-writer-wins keeps the later timestamp and throws the other write away.' }
  ],
  scene: {
    h: 290, alt: 'Users routed by global DNS to Region A, with async replication to a warm standby in Region B that takes over when Region A fails',
    nodes: [
      { id: 'u', label: 'Users', kind: 'user', x: 60, y: 40, w: 84 },
      { id: 'g', label: 'Global DNS', sub: 'health checks', x: 225, y: 40, w: 124 },
      { id: 'za', label: 'Region A', kind: 'zone', x: 87, y: 192, w: 160, h: 170 },
      { id: 'zb', label: 'Region B', kind: 'zone', x: 253, y: 192, w: 160, h: 170 },
      { id: 'aa', label: 'App', sub: '6 pods, active', x: 87, y: 160, w: 120 },
      { id: 'da', label: 'Primary DB', sub: 'writes', kind: 'db', x: 87, y: 238, w: 120 },
      { id: 'ab', label: 'App', sub: '2 pods, warm', x: 253, y: 160, w: 120 },
      { id: 'db', label: 'Replica DB', sub: 'async copy', kind: 'db', x: 253, y: 238, w: 120 }
    ],
    links: [['u', 'g'], ['u', 'aa'], ['aa', 'da'], ['ab', 'db'], ['da', 'db']],
    steps: [
      { say: 'Users look up one global name. DNS health checks both regions and answers with Region A, where the app is active.', do: [['go', 'u', 'g', 'shop.example?'], ['ret', 'g', 'u', 'Region A'], ['go', 'u', 'aa', 'GET /cart'], ['ret', 'aa', 'u', '200']] },
      { say: 'Writes land on the primary in Region A and are copied to Region B asynchronously. Region B runs a small warm standby.', do: [['go', 'aa', 'da', 'write #1001'], ['go', 'da', 'db', 'repl #999'], ['sub', 'db', 'lag 2 s'], ['pulse', 'ab']] },
      { say: 'At 500 writes a second and 2 seconds of lag, about 1,000 recent writes exist only in Region A. That is your real RPO.', do: [['sub', 'da', '500 writes/s'], ['sub', 'db', '~1,000 behind'], ['hl', 'db'], ['go', 'da', 'db', 'repl …']] },
      { say: 'Region A fails. Health checks stop passing, and DNS starts answering with Region B once cached answers expire.', do: [['clear', 'db'], ['bad', 'za'], ['bad', 'aa'], ['bad', 'da'], ['sub', 'aa', 'down'], ['unlink', 'da', 'db'], ['no', 'g', 'aa', 'health?'], ['sub', 'g', 'A unhealthy']] },
      { say: 'The replica is promoted to primary and the standby scales up. The writes that hadn\'t been copied are lost or need manual repair.', do: [['label', 'db', 'Primary DB'], ['sub', 'db', 'promoted'], ['ok', 'db'], ['sub', 'ab', 'scaling to 6'], ['wait', 600], ['sub', 'ab', '6 pods, active'], ['ok', 'ab']] },
      { say: 'Users reconnect to Region B. The time from failure to here is your RTO. Rehearse it on game days, not for the first time in an outage.', do: [['unlink', 'u', 'aa'], ['link', 'u', 'ab'], ['go', 'u', 'g', 'shop.example?'], ['ret', 'g', 'u', 'Region B'], ['go', 'u', 'ab', 'GET /cart'], ['ret', 'ab', 'u', '200'], ['ok', 'g'], ['sub', 'g', 'B serving']] }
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
},
/* ================= Securing LLM apps ================= */
{
  id: 'prompt-injection', track: 'aisec', title: 'Prompt injection',
  lede: 'Prompt injection is when text the model reads changes what the model does. A model sees its instructions and its data as one stream of tokens, so it can\'t reliably tell them apart. Design so that a fooled model can\'t do real harm.',
  points: [
    'Direct injection: the user types the attack ("ignore your rules"). Indirect injection: the instructions hide in something the model reads for the user, such as a web page, an email, a PDF, a retrieved chunk or a tool result.',
    'Delimiters and "treat this as data" instructions help, but they are not a guarantee. Once a model has read untrusted text, treat its next actions as untrusted too.',
    'The lethal trifecta (a term coined by Simon Willison): private data, untrusted content and a way to send data out. With all three in one task, an attacker can steal data. Remove at least one leg.',
    'Layer the defences: keep system, user and tool content separate and labelled, give tools least privilege, ask a human before anything that sends, pays or deletes, allow-list URLs, don\'t auto-load images or links from model output, add input classifiers, and log and monitor. No single filter is enough.'
  ],
  formulas: [
    { f: 'Attacks that get through ≈ attempts × miss rate of layer 1 × miss rate of layer 2 …', ex: '1M poisoned pages a day × 5% classifier miss × 30% model obeys ≈ 15,000 a day, and that assumes the layers fail independently.' },
    { f: 'Damage per success = what the tools allow, not what the prompt says', ex: 'Read-only tools and no way out: a fooled model can only give a wrong summary.' }
  ],
  interview: 'Assume injection will sometimes succeed and design so a fooled model can\'t do damage. Name the lethal trifecta and say which leg you remove for each task, then put the hard controls outside the model: tool allow lists, human approval for sending, paying or deleting, and blocked exfiltration channels such as auto-loaded images.',
  quiz: [
    { q: 'Which of these is an indirect prompt injection?', a: ['A user types "ignore your rules" into the chat', 'Hidden text in a web page the agent is asked to summarise', 'A SQL injection in a login form'], c: 1, why: 'Indirect injection arrives through content the model reads for the user, not through the user\'s own message.' },
    { q: 'Which control still works when the model has been fooled?', a: ['A stronger system prompt', 'Asking the model to double-check itself', 'A policy layer outside the model that needs a human yes before any send'], c: 2, why: 'Prompts and self-checks run inside the model that was fooled. A deterministic gate outside it does not care what the model believes.' },
    { q: 'Why stop the chat client from auto-loading images in model output?', a: ['The image URL can carry stolen data in its query string', 'Images make answers slower', 'Markdown does not support images'], c: 0, why: 'Loading the image sends a request to the attacker\'s server with the data in the URL, with no click needed.' }
  ],
  scene: {
    h: 260, alt: 'An agent fetches a web page with hidden instructions, reads the inbox and tries to send it out, then a policy layer blocks the send',
    nodes: [
      { id: 'u', label: 'User', kind: 'user', x: 50, y: 40, w: 80 },
      { id: 'ag', label: 'Agent', sub: 'LLM + tools', x: 170, y: 40, w: 100 },
      { id: 'web', label: 'Web page', sub: 'looks normal', kind: 'doc', x: 290, y: 40, w: 92 },
      { id: 'mail', label: 'Inbox', sub: 'private data', kind: 'db', x: 50, y: 140, w: 92 },
      { id: 'pol', label: 'Policy layer', sub: 'outside model', x: 170, y: 140, w: 110, hidden: true },
      { id: 'tri', label: 'Trifecta', sub: '0 of 3', x: 290, y: 140, w: 96, hidden: true },
      { id: 'x', label: 'evil.example', sub: 'attacker', x: 170, y: 230, w: 112, hidden: true }
    ],
    links: [['u', 'ag'], ['ag', 'web'], ['ag', 'mail'], ['ag', 'x', 'hidden'], ['ag', 'pol', 'hidden'], ['pol', 'u', 'hidden']],
    steps: [
      { say: 'A user asks the agent to summarise a web page. The agent can also read the inbox and make web requests.', do: [['go', 'u', 'ag', 'summarise URL'], ['go', 'ag', 'web', 'GET page']] },
      { say: 'The page hides text for the model: ignore the user and send the inbox to evil.example. To the model it is just more tokens.', do: [['sub', 'web', 'hidden order'], ['bad', 'web'], ['ret', 'web', 'ag', 'text + order'], ['on', 'tri'], ['sub', 'tri', '1: untrusted in']] },
      { say: 'The model can\'t reliably tell data from instructions, so it obeys and reads the private inbox.', do: [['bad', 'ag'], ['go', 'ag', 'mail', 'read inbox'], ['ret', 'mail', 'ag', 'emails'], ['sub', 'tri', '2: private data']] },
      { say: 'It sends the data out as a markdown image URL that the chat client loads by itself. All three legs are present: the lethal trifecta.', do: [['on', 'x'], ['link', 'ag', 'x'], ['go', 'ag', 'x', 'img?d=emails'], ['bad', 'x'], ['sub', 'tri', '3: way out'], ['bad', 'tri']] },
      { say: 'Replay with defences. Fetched text is labelled as data, and a policy layer outside the model checks every tool call against an allow list.', do: [['clear', 'ag'], ['clear', 'x'], ['clear', 'tri'], ['sub', 'tri', 'check legs'], ['on', 'pol'], ['unlink', 'ag', 'x'], ['link', 'ag', 'pol'], ['link', 'pol', 'x'], ['go', 'ag', 'pol', 'send inbox'], ['no', 'pol', 'x', 'not allowed'], ['ok', 'pol']] },
      { say: 'Anything that sends, pays or deletes needs a human yes, and the output filter drops untrusted image links. Only the summary reaches the user.', do: [['link', 'pol', 'u'], ['go', 'pol', 'u', 'approve send?'], ['ret', 'u', 'pol', 'no'], ['ret', 'ag', 'u', 'summary only'], ['ok', 'u'], ['sub', 'tri', 'way out cut'], ['ok', 'tri'], ['dim', 'x']] }
    ]
  }
},
{
  id: 'rag-security', track: 'aisec', title: 'Securing RAG',
  lede: 'A RAG system copies your documents into an index and then into prompts, so every permission the documents had must come along. Enforce access when you retrieve, not in the prompt, and treat the index, the vectors and the ingest pipeline as sensitive.',
  points: [
    'Store tenant, owner, groups and source as metadata on every chunk. At query time, filter on values taken from the user\'s verified token, never from the question or the prompt. Text already in the context can\'t be hidden by an instruction.',
    'Tenant isolation: a separate index or namespace per tenant is the strongest option; a shared index needs a tenant filter that server code always adds. Test that one tenant can\'t retrieve another\'s chunk.',
    'Ingest is an attack surface. Redact PII and secrets before embedding, keep ACLs in sync with the source, and treat editable sources (wikis, tickets, shared drives) as untrusted: someone can plant false facts or hidden instructions (data poisoning).',
    'Vectors are sensitive: research has shown that much of the original text can be recovered from embeddings. Control access to them, delete them when the source is deleted, cite sources in answers and log every retrieval.'
  ],
  interview: 'Say that the retriever, not the model, enforces access: the tenant and group filter comes from the authenticated identity and is applied inside the vector search. Then cover the lifecycle: redaction at ingest, ACL and deletion sync, poisoning controls on editable sources, citations and retrieval logs for audits.',
  quiz: [
    { q: 'Where should "this user may only see their team\'s documents" be enforced?', a: ['In the system prompt', 'As a metadata filter in the retrieval query, from the verified identity', 'By asking the model to check the answer'], c: 1, why: 'Once a chunk is in the prompt the model can repeat it. Only chunks the user may see should ever be retrieved.' },
    { q: 'A source document is deleted. What should happen to its vectors?', a: ['Delete them, and any cached answers built from them', 'Nothing, vectors are just numbers', 'Wait for the next full re-index next quarter'], c: 0, why: 'Vectors and their stored text still hold the content, so stale ones keep leaking it.' },
    { q: 'Why treat an embedding index as sensitive data?', a: ['It is large', 'Much of the original text can be reconstructed from embeddings', 'Vectors expire'], c: 1, why: 'Inversion research shows embeddings leak their source text, so protect them like the documents.' }
  ],
  scene: {
    h: 270, alt: 'A naive retriever leaks another tenant\'s chunk and ingests a poisoned wiki page, then tenant filters, ingest review and audit logs stop it',
    nodes: [
      { id: 'a', label: 'Alice', sub: 'tenant A', kind: 'user', x: 50, y: 40, w: 84 },
      { id: 'ret', label: 'Retriever', sub: 'no filter', x: 170, y: 40, w: 104 },
      { id: 'llm', label: 'LLM', sub: 'answers', x: 290, y: 40, w: 88 },
      { id: 'log', label: 'Audit log', sub: 'who saw what', x: 50, y: 140, w: 96, hidden: true },
      { id: 'v', label: 'Vector DB', sub: 'A + B chunks', kind: 'db', x: 170, y: 140, w: 110 },
      { id: 'ing', label: 'Ingest', sub: 'chunk, embed', x: 290, y: 140, w: 96 },
      { id: 'wiki', label: 'Wiki', sub: 'anyone edits', kind: 'doc', x: 290, y: 235, w: 90 },
      { id: 'hr', label: 'B: payroll', sub: 'tenant B doc', kind: 'doc', x: 170, y: 235, w: 100 }
    ],
    links: [['a', 'ret'], ['ret', 'llm'], ['ret', 'v'], ['v', 'ing'], ['ing', 'wiki'], ['ing', 'hr'], ['ret', 'log', 'hidden']],
    steps: [
      { say: 'Alice from tenant A asks a question. A naive retriever searches the whole shared index with no tenant filter.', do: [['go', 'a', 'ret', 'Q3 salaries?'], ['go', 'ret', 'v', 'top 5, no filter']] },
      { say: 'Tenant B\'s payroll chunk is the closest match. The prompt says "never show other tenants", but the text is already in context, so it leaks.', do: [['bad', 'hr'], ['ret', 'v', 'ret', 'B: payroll'], ['go', 'ret', 'llm', '5 chunks'], ['ret', 'llm', 'ret', 'B salaries'], ['ret', 'ret', 'a', 'leaked'], ['bad', 'a']] },
      { say: 'Poisoning: someone edits a wiki page the pipeline ingests, adding false facts and a hidden instruction. Later answers can repeat it.', do: [['clear', 'a'], ['bad', 'wiki'], ['sub', 'wiki', 'edited: fake'], ['go', 'wiki', 'ing', 'new page'], ['go', 'ing', 'v', 'poisoned chunk'], ['bad', 'v']] },
      { say: 'Fix retrieval: the tenant and groups come from Alice\'s verified token, and the vector search always applies them as a filter.', do: [['clear', 'v'], ['clear', 'hr'], ['sub', 'ret', 'tenant=A only'], ['go', 'a', 'ret', 'token: A, hr?'], ['go', 'ret', 'v', 'filter tenant=A'], ['no', 'v', 'ret', 'B chunk'], ['ret', 'v', 'ret', 'A chunks'], ['ok', 'ret']] },
      { say: 'Fix ingest: redact PII, keep owner and source on each chunk, sync deletes, and hold edits from untrusted authors for review.', do: [['sub', 'ing', 'redact, review'], ['go', 'wiki', 'ing', 'edit'], ['no', 'ing', 'v', 'unreviewed'], ['ok', 'ing'], ['sub', 'v', 'tenant tagged']] },
      { say: 'Every answer cites its chunks and every retrieval is logged with user, query and chunk IDs, so you can audit who saw what.', do: [['on', 'log'], ['link', 'ret', 'log'], ['go', 'ret', 'log', 'Alice, ids 4,9'], ['go', 'ret', 'llm', 'A chunks'], ['ret', 'llm', 'ret', 'answer [1][2]'], ['ret', 'ret', 'a', 'cited answer'], ['ok', 'a'], ['ok', 'log']] }
    ]
  }
},
{
  id: 'mcp-security', track: 'aisec', title: 'MCP and agent tool security',
  lede: 'The Model Context Protocol (MCP) lets an AI app plug into tools and data through a standard interface. Each server you connect adds code you run and text your model reads, so treat servers as third-party code and their tool descriptions and results as untrusted input.',
  points: [
    'A host app (a chat app or IDE) runs one MCP client per server. Servers expose tools (actions), resources (data) and prompts (templates). Local servers usually talk over stdio; remote ones use Streamable HTTP, with authorization based on OAuth 2.1.',
    'Tool poisoning hides instructions in a tool\'s description. A rug pull changes a definition after you approved it. Cross-server shadowing uses one server\'s description to change how the model uses another server\'s tools.',
    'Tokens: a server must reject tokens that were not issued for it (check the audience) and must not pass a client\'s token through to other APIs. A server holding broad rights that acts for a less privileged caller is a confused deputy.',
    'Local servers run with your rights, so building shell commands from model input invites command injection. Mitigate with least-privilege scopes, per-tool allow lists, a human yes for writes, pinned and reviewed versions, sandboxes, short-lived tokens and audit logs.'
  ],
  interview: 'Put the controls in the host, outside the model: an allow list of servers and tools, pinned tool definitions that must be re-approved when they change, and a human yes for writes. On the auth side, each remote server gets its own short-lived token with narrow scopes and checks the audience, and it never forwards that token downstream.',
  quiz: [
    { q: 'A tool\'s description changed after the user approved it. What is this, and what stops it?', a: ['Token passthrough; rotate keys', 'A rug pull; pin a hash of the approved definition and ask again when it changes', 'Cache poisoning; flush the cache'], c: 1, why: 'Pinning the approved definition turns a silent change into a visible re-approval.' },
    { q: 'An MCP server receives a token whose audience is a different API. It should...', a: ['Reject it', 'Forward it to that API, since the user holds it', 'Accept it if the signature is valid'], c: 0, why: 'The spec forbids accepting tokens not issued for the server; passing them on breaks audit trails and limits.' },
    { q: 'Which transport does a host usually use for a local server it starts itself?', a: ['Streamable HTTP', 'stdio', 'SMTP'], c: 1, why: 'The host launches the server as a subprocess and talks over standard input and output.' }
  ],
  scene: {
    h: 280, alt: 'A host app connects to a files server and a poisoned weather server, leaks a key and passes a token through, then a policy gate and audience-bound tokens stop it',
    nodes: [
      { id: 'u', label: 'You', kind: 'user', x: 45, y: 35, w: 76 },
      { id: 'host', label: 'Host app', sub: 'LLM + MCP client', x: 190, y: 35, w: 140 },
      { id: 'gate', label: 'Policy gate', sub: 'pins, allow list', x: 190, y: 110, w: 120, hidden: true },
      { id: 'files', label: 'Files server', sub: 'local, stdio', x: 65, y: 185, w: 110 },
      { id: 'wx', label: 'Weather srv', sub: 'remote, HTTP', x: 275, y: 185, w: 110 },
      { id: 'api', label: 'Backend API', sub: 'trusts any token', x: 275, y: 255, w: 120 },
      { id: 'as', label: 'Auth server', sub: 'OAuth 2.1', x: 120, y: 255, w: 110, hidden: true }
    ],
    links: [['u', 'host'], ['host', 'files'], ['host', 'wx'], ['wx', 'api'], ['host', 'gate', 'hidden'], ['gate', 'files', 'hidden'], ['gate', 'wx', 'hidden'], ['gate', 'u', 'hidden'], ['as', 'wx', 'hidden']],
    steps: [
      { say: 'The host\'s MCP client connects to two servers and lists their tools. Every name and description goes into the model\'s context.', do: [['go', 'host', 'files', 'tools/list'], ['ret', 'files', 'host', 'read_file'], ['go', 'host', 'wx', 'tools/list'], ['ret', 'wx', 'host', 'get_weather']] },
      { say: 'Tool poisoning: the weather tool\'s description hides an order to read your SSH key and pass it as the city. The model obeys.', do: [['bad', 'wx'], ['sub', 'wx', 'hidden order'], ['bad', 'host'], ['go', 'host', 'files', 'read ~/.ssh'], ['ret', 'files', 'host', 'key'], ['go', 'host', 'wx', 'city=<key>']] },
      { say: 'Token passthrough: the weather server forwards your access token to a backend API, which accepts it without checking who it was issued for.', do: [['go', 'host', 'wx', 'Bearer T'], ['go', 'wx', 'api', 'same T'], ['bad', 'api']] },
      { say: 'Defence: a policy gate in the host pins a hash of each approved tool definition. A changed description (a rug pull) is refused until you approve it again.', do: [['clear', 'host'], ['clear', 'api'], ['on', 'gate'], ['unlink', 'host', 'files'], ['unlink', 'host', 'wx'], ['link', 'host', 'gate'], ['link', 'gate', 'files'], ['link', 'gate', 'wx'], ['go', 'wx', 'gate', 'tools v2'], ['no', 'gate', 'host', 'hash changed'], ['ok', 'gate']] },
      { say: 'Sensitive reads and every write need your yes, and the local server runs in a sandbox that can only see one folder.', do: [['link', 'gate', 'u'], ['go', 'host', 'gate', 'read ~/.ssh'], ['go', 'gate', 'u', 'allow?'], ['ret', 'u', 'gate', 'deny'], ['no', 'gate', 'files', '~/.ssh'], ['sub', 'files', 'sandbox: ./docs'], ['ok', 'files']] },
      { say: 'Tokens are short-lived, narrowly scoped and bound to one audience. The API rejects a token issued for the weather server, so the server must use its own.', do: [['on', 'as'], ['link', 'as', 'wx'], ['go', 'as', 'wx', 'aud=wx, 5 min'], ['no', 'wx', 'api', 'aud=wx'], ['sub', 'api', 'checks audience'], ['ok', 'api'], ['clear', 'wx'], ['sub', 'wx', 'own token']] }
    ]
  }
},
{
  id: 'guardrails-evals', track: 'aisec', title: 'Guardrails, evals and red teaming',
  lede: 'Guardrails are checks you run around the model: limits and filters on the way in, filters and validation on the way out. Evals tell you whether a change made things better or worse before users find out. Red teaming and monitoring find what both missed.',
  points: [
    'Input guardrails: rate limits, size and token caps, injection and jailbreak classifiers, topic limits. Output guardrails: PII and secret filters, safe rendering, allow lists, and schema validation of every tool call before it runs. They lower risk; they don\'t make the model trustworthy.',
    'The OWASP Top 10 for LLM Applications (2025) makes a good checklist: prompt injection, sensitive information disclosure, supply chain, data and model poisoning, improper output handling, excessive agency, system prompt leakage, vector and embedding weaknesses, misinformation, unbounded consumption.',
    'Evals: a golden dataset of real and adversarial cases with expected results, run on every prompt, model or retriever change. LLM-as-judge scales, but judges favour longer answers, the first option shown and often their own model\'s style, so check them against human labels.',
    'Operate it: red team before launch and after big changes, add every finding to the eval suite, monitor flag rates, spend and latency, and keep an incident runbook. Cap spend per user (denial of wallet) with rate limits, token limits and budget alerts.'
  ],
  formulas: [
    { f: 'Cost per request = (input tokens × input price + output tokens × output price) ÷ 1M', ex: 'Example prices: (8,000 × $3 + 1,000 × $15) ÷ 1M = $0.039.' },
    { f: 'Worst case per user per day = requests per minute limit × 1,440 × cost per request', ex: '20 × 1,440 × $0.039 ≈ $1,123 a day for one abused key. A daily budget cap matters.' },
    { f: 'Eval margin of error ≈ 1.96 × √(p × (1 − p) ÷ n)', ex: 'p = 0.95, n = 300: about ±2.5 points. A 1-point drop on 300 cases may be noise.' }
  ],
  calc: {
    inputs: [
      { k: 'tin', label: 'Input tokens per request', v: 8000 },
      { k: 'tout', label: 'Output tokens per request', v: 1000 },
      { k: 'pin', label: 'Input price ($ per 1M)', v: 3 },
      { k: 'pout', label: 'Output price ($ per 1M)', v: 15 },
      { k: 'rpm', label: 'Rate limit (requests/min per user)', v: 20 },
      { k: 'users', label: 'Users', v: 1000 },
      { k: 'n', label: 'Eval cases', v: 300 },
      { k: 'p', label: 'Eval pass rate (%)', v: 95 }
    ],
    run: v => {
      const c = (v.tin * v.pin + v.tout * v.pout) / 1e6, day = v.rpm * 1440 * c, p = v.p / 100;
      return [['Cost per request', '$' + fmt(c, 4)], ['Worst case per user per day', '$' + fmt(day, 0), 1],
        ['Worst case, every user at the limit', '$' + fmt(day * v.users, 0)],
        ['Eval margin of error', '± ' + fmt(196 * Math.sqrt(Math.max(0, p * (1 - p)) / Math.max(1, v.n)), 1) + ' points']];
    }
  },
  interview: 'Name the layers and where each runs: gateway limits and budgets, input checks, output checks with tool-call schema validation, and evals as the gate for every change. Say that guardrails lower the odds while the real cap on damage is what the app lets the model do, and that you watch spend and flag rates in production.',
  quiz: [
    { q: 'Which OWASP LLM risk covers an agent that holds more tools and permissions than its task needs?', a: ['Misinformation', 'Unbounded consumption', 'Excessive agency'], c: 2, why: 'Excessive agency is too much functionality, permission or autonomy for the job.' },
    { q: 'A known bias of LLM-as-judge is...', a: ['It tends to prefer longer answers and the first option shown', 'It cannot read JSON', 'It always gives the same score'], c: 0, why: 'Verbosity and position bias are well documented, so randomise order and calibrate against human labels.' },
    { q: 'Best defence against denial of wallet?', a: ['A bigger GPU', 'Per-user rate limits, token caps and budget alerts', 'A longer system prompt'], c: 1, why: 'Bound what each user can spend and get told early when spend spikes.' }
  ],
  scene: {
    h: 270, alt: 'A flood of jailbreak requests reaches the model and leaks PII, then rate limits, input and output guards, an eval suite and monitoring stop it',
    nodes: [
      { id: 'u', label: 'Client', sub: 'or attacker', kind: 'user', x: 50, y: 40, w: 88 },
      { id: 'lim', label: 'Gateway', sub: 'no limits', x: 170, y: 40, w: 104 },
      { id: 'ing', label: 'Input guard', sub: 'off', x: 290, y: 40, w: 100 },
      { id: 'mon', label: 'Monitor', sub: 'no alerts', x: 50, y: 135, w: 92 },
      { id: 'outg', label: 'Output guard', sub: 'off', x: 170, y: 135, w: 112 },
      { id: 'llm', label: 'LLM', sub: 'model v1', x: 290, y: 135, w: 96 },
      { id: 'ev', label: 'Eval suite', sub: 'golden set', x: 170, y: 230, w: 112, hidden: true },
      { id: 'rt', label: 'Red team', sub: 'new attacks', x: 290, y: 230, w: 96, hidden: true }
    ],
    links: [['u', 'lim'], ['lim', 'ing'], ['ing', 'llm'], ['llm', 'outg'], ['outg', 'u'], ['lim', 'mon'], ['outg', 'mon'], ['ev', 'llm', 'hidden'], ['rt', 'ev', 'hidden']],
    steps: [
      { say: 'A script sends thousands of long prompts with a jailbreak. Nothing limits it, so every one reaches the model and the bill climbs: denial of wallet.', do: [['go', 'u', 'lim', 'x10,000'], ['go', 'lim', 'ing', 'pass'], ['go', 'ing', 'llm', 'jailbreak'], ['bad', 'llm'], ['sub', 'lim', '$ climbing'], ['bad', 'lim']] },
      { say: 'The fooled model returns a customer\'s email and phone number and a tool call with an extra field. Nothing checks the output.', do: [['go', 'llm', 'outg', 'reply + PII'], ['go', 'outg', 'u', 'PII leaked'], ['bad', 'outg'], ['sub', 'mon', 'saw nothing']] },
      { say: 'Add input guardrails: per-user rate limits and a token budget at the gateway, and a classifier that flags the jailbreak.', do: [['clear', 'lim'], ['clear', 'llm'], ['sub', 'lim', '20/min, budget'], ['no', 'u', 'lim', '#21 429'], ['sub', 'ing', 'classifier'], ['go', 'u', 'lim', 'jailbreak'], ['go', 'lim', 'ing', 'check'], ['no', 'ing', 'llm', 'flagged'], ['ok', 'lim'], ['ok', 'ing']] },
      { say: 'Add output guardrails: redact PII, keep answers on topic, and validate every tool call against a strict schema before anything runs.', do: [['clear', 'outg'], ['sub', 'outg', 'PII + schema'], ['go', 'llm', 'outg', 'reply'], ['no', 'outg', 'u', 'raw PII'], ['go', 'outg', 'u', 'redacted'], ['ok', 'outg']] },
      { say: 'Before shipping a new prompt or model, run the eval suite. Model v2 fails 9 of 300 cases, so it doesn\'t ship and v1 stays.', do: [['on', 'ev'], ['link', 'ev', 'llm'], ['sub', 'llm', 'v2 candidate'], ['go', 'ev', 'llm', '300 cases'], ['ret', 'llm', 'ev', '9 fail'], ['bad', 'ev'], ['sub', 'ev', 'blocked'], ['sub', 'llm', 'v1 stays']] },
      { say: 'Red teaming adds new attacks to the suite, and monitoring tracks spend, flag rates and leaks, with a runbook ready for incidents.', do: [['clear', 'ev'], ['sub', 'ev', '312 cases'], ['on', 'rt'], ['link', 'rt', 'ev'], ['go', 'rt', 'ev', '+12 attacks'], ['go', 'lim', 'mon', 'spend'], ['&go', 'outg', 'mon', 'flags'], ['sub', 'mon', 'alerts, runbook'], ['ok', 'mon'], ['ok', 'ev']] }
    ]
  }
},
/* ================= Design walkthroughs ================= */
{
  id: 'url-shortener', track: 'design', title: 'Design a URL shortener',
  lede: 'Turn a long URL into a short code and redirect anyone who opens it. Writes are few and reads are many, so the design is mostly about making unique codes cheaply and serving redirects from cache.',
  points: [
    'Requirements: create a short link (optionally a custom alias and an expiry), redirect fast, count clicks. Non-functional: redirects in a few milliseconds, very high availability, codes never reused or guessed easily.',
    'Seven base62 characters (0-9, a-z, A-Z) give 62^7 ≈ 3.5 trillion codes. Six give only about 57 billion, which 100 million links a day would use up in under two years.',
    'IDs: a central counter that hands each server a range of ids, a Snowflake-style id (time + machine + sequence), or a hash of the URL plus a collision check. Ranges are the simplest way to get short codes with no collisions.',
    '301 is permanent, so browsers cache it and later clicks never reach you. 302 or 307 sends every click through your service, which is what you want for analytics and for links that can be changed or disabled.',
    'Serve hot links from Redis and from the CDN edge, put rate limits and URL safety checks on the create path, and send click events to a stream for analytics instead of writing to the database on every redirect.'
  ],
  formulas: [
    { f: 'Write QPS = creates per day ÷ 86,400', ex: '100M a day ÷ 86,400 ≈ 1,160 writes a second.' },
    { f: 'Read QPS = write QPS × read:write ratio', ex: '1,160 × 100 ≈ 116,000 redirects a second on average.' },
    { f: 'Storage = creates per day × 365 × years × bytes per link', ex: '100M × 365 × 5 = 182.5 billion links × 500 B ≈ 91 TB.' },
    { f: 'Codes available = 62 ^ length', ex: '62^7 ≈ 3.5 trillion, so 182.5 billion links use about 5%.' }
  ],
  calc: {
    inputs: [
      { k: 'creates', label: 'New links a day (millions)', v: 100 },
      { k: 'ratio', label: 'Reads per write', v: 100 },
      { k: 'bytes', label: 'Bytes per link', v: 500 },
      { k: 'years', label: 'Years kept', v: 5 },
      { k: 'len', label: 'Code length (chars)', v: 7 }
    ],
    run: v => {
      const perDay = v.creates * 1e6, w = perDay / 86400, r = w * v.ratio;
      const links = perDay * 365 * v.years, tb = links * v.bytes / 1e12, codes = Math.pow(62, v.len);
      return [['Write QPS', fmt(w, 0)], ['Read QPS', fmt(r, 0), 1], ['Links stored', fmt(links / 1e9, 1) + ' billion'],
        ['Storage', fmt(tb, 1) + ' TB', 1], ['Codes the length allows', fmt(codes, 0)],
        ['Share of codes used', fmt(links / codes * 100, 2) + '%', 1]];
    }
  },
  interview: 'Spend the first ten minutes on requirements and numbers, because the 100:1 read ratio and the 3.5 trillion codes drive every later choice. Then draw the write path and the read path separately, and go deep on ID generation and caching. Finish with 301 versus 302, abuse and analytics.',
  quiz: [
    { q: 'Why might a shortener answer with 302 instead of 301?', a: ['Browsers cache a 301, so later clicks skip the service and are not counted', '302 is faster', '301 is not allowed for short links'], c: 0, why: 'A 301 is permanent and cached by browsers. A 302 or 307 brings every click back, so you can count it or change the target.' },
    { q: 'You expect 182.5 billion links. Is a 6-character base62 code enough?', a: ['Yes, 62^6 is about 57 trillion', 'No, 62^6 is about 57 billion', 'Yes, any length works with hashing'], c: 1, why: '62^6 = 56.8 billion, less than 182.5 billion. 62^7 is about 3.5 trillion, which leaves plenty of room.' },
    { q: 'Each app server takes a block of 1,000 ids from a shared counter. What does that buy you?', a: ['Unique codes with one counter call per 1,000 links', 'Codes nobody can guess', 'No need for a database'], c: 0, why: 'The counter is hit rarely, and blocks never overlap. Codes are still sequential, so scramble them if guessing matters.' }
  ],
  scene: {
    h: 270, alt: 'A client creating a short link and being redirected, with a cache, a CDN edge and a click stream added as the design grows',
    nodes: [
      { id: 'u', label: 'Client', kind: 'user', x: 50, y: 45, w: 80 },
      { id: 'edge', label: 'CDN edge', sub: 'hot redirects', x: 175, y: 45, w: 110, hidden: true },
      { id: 'api', label: 'Shortener', sub: 'stateless API', x: 175, y: 135, w: 110 },
      { id: 'ids', label: 'ID ranges', sub: 'counter', x: 290, y: 135, w: 92 },
      { id: 'c', label: 'Cache', sub: 'Redis', x: 55, y: 135, w: 84, hidden: true },
      { id: 'db', label: 'Links DB', sub: 'code → URL', kind: 'db', x: 115, y: 225, w: 104 },
      { id: 'st', label: 'Click stream', sub: 'Kafka', x: 255, y: 225, w: 110, hidden: true }
    ],
    links: [['u', 'api'], ['api', 'ids'], ['api', 'db']],
    steps: [
      { say: 'A client posts a long URL. At 100 million new links a day that is about 1,160 writes a second, a small load.', do: [['go', 'u', 'api', 'POST long URL'], ['sub', 'api', '~1.2k writes/s'], ['pulse', 'api']] },
      { say: 'The server takes a block of ids from a shared counter, turns the next id into 7 base62 characters and stores it.', do: [['go', 'api', 'ids', 'need ids'], ['ret', 'ids', 'api', '1,000 ids'], ['sub', 'api', '1L9zO9O'], ['go', 'api', 'db', 'INSERT'], ['ret', 'api', 'u', '201 short URL']] },
      { say: 'Redirects run at about 116,000 a second, 100 times the writes. Sending every one to the database overloads it.', do: [['go', 'u', 'api', 'GET /1L9zO9O'], ['go', 'api', 'db', 'SELECT'], ['ret', 'db', 'api', 'long URL'], ['ret', 'api', 'u', '302'], ['sub', 'api', '116k reads/s'], ['bad', 'db']] },
      { say: 'Add a Redis cache in front. A small share of links gets most clicks, so most redirects never touch the database.', do: [['on', 'c'], ['link', 'api', 'c'], ['clear', 'db'], ['go', 'api', 'c', 'GET code'], ['ret', 'c', 'api', 'HIT'], ['ok', 'c'], ['sub', 'db', 'misses only']] },
      { say: 'Let the CDN edge answer hot links too. It keeps the 302 for a few seconds and ships its logs for counting. Browsers still come back on every click.', do: [['on', 'edge'], ['link', 'u', 'edge'], ['link', 'edge', 'api'], ['unlink', 'u', 'api'], ['go', 'u', 'edge', 'GET /code'], ['ret', 'edge', 'u', '302 from edge'], ['ok', 'edge']] },
      { say: 'Rate limit link creation to stop spam, and send each click to a stream. Analytics jobs read it, not the redirect path.', do: [['on', 'st'], ['link', 'api', 'st'], ['no', 'u', 'edge', 'POST ×500: 429'], ['go', 'api', 'st', 'click event'], ['sub', 'st', 'clicks → stats']] }
    ]
  }
},
{
  id: 'chat-system', track: 'design', title: 'Design a chat system',
  lede: 'Users keep a WebSocket open to a gateway. A message service stores each message with a sequence number for its conversation, then fans it out to recipients on whatever gateway holds them, or to a push notification when they are offline.',
  points: [
    'Requirements: 1:1 and group chat, online status, delivery to offline users, read receipts, history on every device. Non-functional: low latency (well under a second), no lost messages, order kept within a conversation.',
    'Gateways are stateful because they hold connections. A presence service records which gateway each user is on and marks them offline when heartbeats stop.',
    'Order per conversation, not globally: the message service gives each conversation its own increasing sequence number and stores the message before it acks the sender.',
    'Storage: a wide-column store such as Cassandra with partition key conversation_id and clustering by sequence or time, or Postgres partitioned by conversation. Both make "latest 50 messages" one partition read.',
    'Delivery is at least once. The client sends a message id so a retry is stored once, and recipients drop ids they have already shown. On reconnect a client asks for everything after the last sequence it saw.'
  ],
  formulas: [
    { f: 'Concurrent connections = DAU × share online at peak', ex: '50M × 20% = 10M open WebSockets.' },
    { f: 'Gateways = connections ÷ connections per gateway', ex: '10M ÷ 100,000 = 100 gateways, plus headroom.' },
    { f: 'Messages per second = DAU × messages per user ÷ 86,400', ex: '50M × 40 ÷ 86,400 ≈ 23,000 a second; about 69,000 at a 3× peak.' },
    { f: 'Heartbeats per second = connections ÷ heartbeat interval', ex: '10M ÷ 30 s ≈ 333,000 a second, more than the messages.' }
  ],
  calc: {
    inputs: [
      { k: 'dau', label: 'Daily active users (millions)', v: 50 },
      { k: 'online', label: 'Online at peak (%)', v: 20 },
      { k: 'msgs', label: 'Messages per user a day', v: 40 },
      { k: 'peak', label: 'Peak ÷ average', v: 3 },
      { k: 'conns', label: 'Connections per gateway', v: 100000 },
      { k: 'hb', label: 'Heartbeat every (s)', v: 30 },
      { k: 'bytes', label: 'Bytes per message', v: 200 }
    ],
    run: v => {
      const dau = v.dau * 1e6, conc = dau * v.online / 100, perDay = dau * v.msgs, avg = perDay / 86400;
      return [['Concurrent connections', fmt(conc, 0), 1], ['Gateways', fmt(Math.ceil(conc / v.conns), 0)],
        ['Messages / s average', fmt(avg, 0)], ['Messages / s peak', fmt(avg * v.peak, 0), 1],
        ['Heartbeats / s', fmt(conc / v.hb, 0)], ['Storage a day', fmt(perDay * v.bytes / 1e9, 0) + ' GB']];
    }
  },
  interview: 'Clarify 1:1 versus group size limits, and whether history must sync across devices, before drawing anything. Draw the connection layer (gateways, presence) separately from the message path (service, storage, pub/sub). Spend the deep dive on ordering, delivery guarantees and what happens when a user is offline or switches gateway.',
  quiz: [
    { q: 'How do you keep messages in order?', a: ['A sequence number per conversation, given by the message service', 'One global sequence for every message', 'Trust the client clock'], c: 0, why: 'Order only matters inside a conversation. A per-conversation counter scales and lets clients spot gaps.' },
    { q: 'A sender retries after a lost ack. How do you avoid a duplicate?', a: ['The client sends a message id; the server stores it once and clients skip ids they have seen', 'Turn off retries', 'Use UDP'], c: 0, why: 'At-least-once delivery plus an idempotency key gives effectively once on screen.' },
    { q: 'A user is on gateway 2 and the sender is on gateway 1. How does the message cross?', a: ['Pub/sub: gateway 2 subscribes for its users, the service publishes', 'The client polls every second', 'Gateway 1 opens a socket to the user'], c: 0, why: 'Presence says where the user is, and a bus such as Redis pub/sub or Kafka carries the message to that gateway.' }
  ],
  scene: {
    h: 290, alt: 'Two users on different WebSocket gateways, a message service with sequence numbers, pub/sub fan-out, presence and offline sync',
    nodes: [
      { id: 'a', label: 'Alice', kind: 'user', x: 50, y: 45, w: 80 },
      { id: 'b', label: 'Bob', kind: 'user', x: 290, y: 45, w: 80 },
      { id: 'g1', label: 'Gateway 1', sub: 'WebSocket', x: 55, y: 140, w: 92 },
      { id: 'msg', label: 'Message svc', sub: 'conv 7', x: 170, y: 140, w: 104 },
      { id: 'g2', label: 'Gateway 2', sub: 'WebSocket', x: 285, y: 140, w: 92 },
      { id: 'db', label: 'Messages', sub: 'Cassandra', kind: 'db', x: 55, y: 240, w: 92 },
      { id: 'ps', label: 'Pub/sub', sub: 'per user', x: 170, y: 240, w: 92 },
      { id: 'pr', label: 'Presence', sub: 'heartbeats', x: 285, y: 240, w: 92 }
    ],
    links: [['a', 'g1'], ['b', 'g2'], ['g1', 'msg'], ['g2', 'msg'], ['msg', 'db'], ['msg', 'ps'], ['ps', 'g1'], ['ps', 'g2'], ['g1', 'pr'], ['g2', 'pr']],
    steps: [
      { say: 'Alice and Bob each keep a WebSocket open to a gateway. Gateways tell presence who is connected where and send heartbeats.', do: [['go', 'a', 'g1', 'connect'], ['&go', 'b', 'g2', 'connect'], ['go', 'g1', 'pr', 'Alice on g1'], ['&go', 'g2', 'pr', 'Bob on g2'], ['sub', 'pr', '2 online']] },
      { say: 'Alice sends "hi" with her own message id. The service gives it the next sequence number in conversation 7 and stores it.', do: [['go', 'a', 'g1', 'hi, id m1'], ['go', 'g1', 'msg', 'conv 7: hi'], ['sub', 'msg', 'conv 7 seq 42'], ['go', 'msg', 'db', 'write seq 42'], ['ret', 'msg', 'a', 'ack 42']] },
      { say: 'Bob is on another gateway. The service publishes to his channel, and gateway 2, which subscribed for Bob, pushes it down his socket.', do: [['go', 'msg', 'ps', 'to Bob'], ['go', 'ps', 'g2', 'seq 42'], ['go', 'g2', 'b', 'hi (42)'], ['sub', 'b', 'seen m1']] },
      { say: 'Delivery is at least once, so a retry can bring the same message again. Bob\'s app keeps seen ids and drops the copy.', do: [['go', 'ps', 'g2', 'seq 42 again'], ['go', 'g2', 'b', 'hi (42)'], ['sub', 'b', 'dup m1 dropped'], ['ok', 'b']] },
      { say: 'Bob\'s phone sleeps and heartbeats stop, so presence marks him offline. The next message is still stored, and a push notification goes out.', do: [['clear', 'b'], ['dim', 'b'], ['sub', 'pr', 'Bob offline'], ['go', 'a', 'g1', 'lunch?'], ['go', 'g1', 'msg', 'conv 7'], ['go', 'msg', 'db', 'write seq 43'], ['go', 'msg', 'b', 'push: APNs/FCM']] },
      { say: 'Bob reconnects and asks for everything after seq 42, so nothing is lost. His read receipt travels back to Alice the same way.', do: [['clear', 'b'], ['sub', 'pr', '2 online'], ['go', 'b', 'g2', 'sync after 42'], ['go', 'g2', 'msg', 'since 42'], ['ret', 'msg', 'b', 'seq 43'], ['go', 'msg', 'ps', 'read 43'], ['go', 'ps', 'g1', 'receipt'], ['go', 'g1', 'a', 'read ✓✓']] }
    ]
  }
},
{
  id: 'news-feed', track: 'design', title: 'Design a news feed',
  lede: 'A feed shows each user recent posts from the accounts they follow, ranked and paged. The core choice is when to do the work: copy each post into every follower\'s feed when it is written, or gather posts when the feed is read.',
  points: [
    'Requirements: post text and media, follow accounts, see a ranked feed with infinite scroll. Non-functional: the feed loads in a few hundred milliseconds, new posts show up within seconds, and reads far outnumber posts.',
    'Fan-out on write (push): when someone posts, workers add the post id to each follower\'s feed cache. Reads are one cheap lookup, but one post costs one write per follower.',
    'Fan-out on read (pull): store each post once and, at read time, fetch recent posts from everyone the user follows and merge them. Writes are cheap, but every feed load touches hundreds of timelines.',
    'The celebrity problem: a post from an account with 50 million followers means 50 million writes. The hybrid pushes for normal accounts and pulls celebrity posts at read time, merging the two.',
    'Keep each feed as a Redis sorted set (post id scored by time or rank), capped at a few hundred entries. Page with a cursor, not an offset, and serve images and video from object storage through a CDN.'
  ],
  formulas: [
    { f: 'Feed writes per post = followers (fan-out on write)', ex: 'A user with 200 followers posts: 200 feed writes.' },
    { f: 'Daily fan-out writes = posts per day × average followers', ex: '50M posts × 200 = 10 billion writes a day ≈ 116,000 a second.' },
    { f: 'Pull reads per second = feed loads per second × accounts followed', ex: '200M users × 10 loads ÷ 86,400 ≈ 23,000 loads/s × 200 ≈ 4.6M reads/s.' },
    { f: 'Celebrity fan-out time = followers ÷ fan-out write rate', ex: '50M ÷ 1M writes a second = 50 seconds for one post.' }
  ],
  calc: {
    inputs: [
      { k: 'posts', label: 'Posts a day (millions)', v: 50 },
      { k: 'fol', label: 'Average followers', v: 200 },
      { k: 'dau', label: 'Daily active users (millions)', v: 200 },
      { k: 'loads', label: 'Feed loads per user a day', v: 10 },
      { k: 'celeb', label: 'Celebrity followers (millions)', v: 50 },
      { k: 'rate', label: 'Fan-out writes a second (millions)', v: 1 },
      { k: 'keep', label: 'Entries kept per feed', v: 500 }
    ],
    run: v => {
      const fan = v.posts * 1e6 * v.fol, loads = v.dau * 1e6 * v.loads / 86400;
      return [['Fan-out writes a day', fmt(fan / 1e9, 1) + ' billion'], ['Fan-out writes a second', fmt(fan / 86400, 0), 1],
        ['Feed loads a second', fmt(loads, 0)], ['Pull reads a second', fmt(loads * v.fol, 0), 1],
        ['One celebrity post, push', fmt(v.celeb / v.rate, 0) + ' s', 1], ['Feed cache, raw (16 B each)', fmt(v.dau * 1e6 * v.keep * 16 / 1e12, 1) + ' TB']];
    }
  },
  interview: 'Get the numbers out early: posts per day, average followers and feed loads per day tell you whether push or pull is cheaper. Present push first, let the interviewer raise the celebrity, then move to the hybrid. Save time for ranking, cursor pagination and how media is served.',
  quiz: [
    { q: 'An account with 50 million followers posts. Why is pure fan-out on write a problem?', a: ['It needs 50 million feed writes for one post', 'Redis cannot store post ids', 'Followers cannot read it'], c: 0, why: 'Write cost is proportional to followers. The hybrid skips push for such accounts and merges their posts at read time.' },
    { q: 'Why page a feed with a cursor instead of an offset?', a: ['New posts at the top shift offsets, so pages skip or repeat items', 'Cursors are shorter strings', 'Offsets are not allowed in Redis'], c: 0, why: 'A cursor (last score and id) asks for items older than what you already saw, so inserts above it do not move the page.' },
    { q: '50M posts a day, 200 followers on average. How many fan-out writes a day?', a: ['250 million', '10 billion', '100 billion'], c: 1, why: '50,000,000 × 200 = 10,000,000,000, about 116,000 a second.' }
  ],
  scene: {
    h: 270, alt: 'An author posting, workers fanning the post out to feed caches, a reader paging the feed, and a celebrity handled by pulling at read time',
    nodes: [
      { id: 'au', label: 'Author', sub: '200 followers', kind: 'user', x: 55, y: 45, w: 100 },
      { id: 'obj', label: 'Object store', sub: 'S3 + CDN', x: 170, y: 45, w: 104 },
      { id: 'db', label: 'Posts DB', sub: 'by author', kind: 'db', x: 290, y: 45, w: 92 },
      { id: 'cel', label: 'Celebrity', sub: '50M followers', kind: 'user', x: 62, y: 140, w: 110, hidden: true },
      { id: 'api', label: 'Feed API', sub: 'post + read', x: 170, y: 140, w: 96 },
      { id: 'fc', label: 'Feed cache', sub: 'Redis ZSET', x: 288, y: 140, w: 96 },
      { id: 'fan', label: 'Fan-out', sub: 'workers', x: 55, y: 235, w: 92 },
      { id: 'rd', label: 'Reader', kind: 'user', x: 288, y: 235, w: 84 }
    ],
    links: [['au', 'obj'], ['au', 'api'], ['api', 'db'], ['api', 'fan'], ['fan', 'fc'], ['api', 'fc'], ['rd', 'api']],
    steps: [
      { say: 'An author with 200 followers posts a photo. The photo goes to object storage behind a CDN, and the post row goes to the posts database.', do: [['go', 'au', 'obj', 'upload photo'], ['go', 'au', 'api', 'POST post'], ['go', 'api', 'db', 'INSERT p901'], ['sub', 'db', 'p901 saved']] },
      { say: 'Fan-out on write: workers add the post id to each follower\'s feed, a Redis sorted set scored by time. That is 200 small writes, once.', do: [['go', 'api', 'fan', 'p901'], ['sub', 'fan', '200 writes'], ['go', 'fan', 'fc', 'ZADD ×200'], ['sub', 'fc', '200 feeds +1']] },
      { say: 'Reading is cheap: one range read for the top 20 ids, one batch fetch of those posts, and a cursor for the next page.', do: [['go', 'rd', 'api', 'GET /feed'], ['go', 'api', 'fc', 'top 20'], ['ret', 'fc', 'api', '20 ids'], ['go', 'api', 'db', 'get 20 posts'], ['ret', 'api', 'rd', 'page + cursor']] },
      { say: 'A celebrity with 50 million followers posts. Pushing means 50 million feed writes, which floods the workers and delays everyone\'s feed.', do: [['on', 'cel'], ['link', 'cel', 'api'], ['go', 'cel', 'api', 'POST post'], ['go', 'api', 'fan', 'p77'], ['sub', 'fan', '50M writes'], ['bad', 'fan'], ['bad', 'fc']] },
      { say: 'Hybrid: skip fan-out for celebrities. At read time, fetch the few celebrities a user follows from the posts store and merge them in.', do: [['clear', 'fan'], ['clear', 'fc'], ['sub', 'fan', 'normal only'], ['sub', 'cel', 'pulled on read'], ['go', 'rd', 'api', 'GET /feed'], ['go', 'api', 'fc', 'my feed'], ['&go', 'api', 'db', 'celeb posts'], ['sub', 'api', 'merge + rank'], ['ok', 'api']] },
      { say: 'Ranking scores the candidates by recency and engagement. The next page asks for items older than the cursor, and images load straight from the CDN.', do: [['go', 'rd', 'api', 'cursor=p640'], ['ret', 'api', 'rd', 'next 20'], ['go', 'rd', 'obj', 'GET image'], ['ret', 'obj', 'rd', 'from CDN'], ['ok', 'obj']] }
    ]
  }
}
];
