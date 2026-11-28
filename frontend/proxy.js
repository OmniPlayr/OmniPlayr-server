const net = require('net');
const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const PROXY_PORT = parseInt(process.env.PROXY_PORT || '8223');
const VITE_PORT = parseInt(process.env.VITE_PORT || '8222');
const BACKEND_HOST = process.env.BACKEND_HOST || 'backend';
const BACKEND_PORT = 8224;
const CERT_DIR = process.env.CERT_DIR || '/app/certs';
const CERT_FILE = path.join(CERT_DIR, 'frontend.crt');
const KEY_FILE = path.join(CERT_DIR, 'frontend.key');
const CA_FILE = path.join(CERT_DIR, 'ca.crt');
const CA_KEY_FILE = path.join(CERT_DIR, 'ca.key');
const FATAL_STATE_FILE = process.env.FATAL_STATE_FILE || '/app/logs/backend-fatal.json';

function ensureCerts() {
    if (fs.existsSync(CERT_FILE) && fs.existsSync(KEY_FILE)) return;

    fs.mkdirSync(CERT_DIR, { recursive: true });

    let ip = '127.0.0.1';
    try { ip = execSync('hostname -i').toString().trim().split(' ')[0]; } catch {}

    const caExists = fs.existsSync(CA_FILE) && fs.existsSync(CA_KEY_FILE);

    if (caExists) {
        fs.writeFileSync('/tmp/frontend_san.cnf', `[v3_req]\nsubjectAltName=DNS:localhost,IP:127.0.0.1,IP:${ip}\n`);
        execSync(`openssl genrsa -out ${KEY_FILE} 2048`, { stdio: 'pipe' });
        execSync(`openssl req -new -key ${KEY_FILE} -out /tmp/frontend.csr -subj "/CN=omniplayr-frontend"`, { stdio: 'pipe' });
        execSync(`openssl x509 -req -in /tmp/frontend.csr -CA ${CA_FILE} -CAkey ${CA_KEY_FILE} -CAcreateserial -out ${CERT_FILE} -days 3650 -sha256 -extfile /tmp/frontend_san.cnf -extensions v3_req`, { stdio: 'pipe' });
    } else {
        execSync(`openssl req -x509 -newkey rsa:2048 -keyout ${KEY_FILE} -out ${CERT_FILE} -days 3650 -nodes -subj "/CN=omniplayr-frontend" -addext "subjectAltName=DNS:localhost,IP:127.0.0.1,IP:${ip}"`, { stdio: 'pipe' });
    }

    console.log('Frontend certificate generated');
}

function serveFatalState(res) {
    const headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };
    try {
        const body = fs.existsSync(FATAL_STATE_FILE)
            ? fs.readFileSync(FATAL_STATE_FILE)
            : Buffer.from(JSON.stringify({ active: false }));
        res.writeHead(200, headers).end(body);
    } catch (err) {
        res.writeHead(500, headers).end(JSON.stringify({ active: false, error: err.message }));
    }
}

function upstreamOptions(req, headers) {
    const pathname = req.url.split('?')[0];
    const isApi = pathname === '/api' || pathname.startsWith('/api/');
    return {
        host: isApi ? BACKEND_HOST : '127.0.0.1',
        port: isApi ? BACKEND_PORT : VITE_PORT,
        method: req.method,
        path: req.url,
        headers: { ...headers, 'x-forwarded-proto': req.socket.encrypted ? 'https' : 'http' },
    };
}

function forwardHeaders(headers) {
    const forwarded = { ...headers };
    const connectionHeaders = (headers.connection || '').split(',');
    for (const name of ['connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization',
        'te', 'trailer', 'transfer-encoding', 'upgrade', ...connectionHeaders]) {
        delete forwarded[name.trim().toLowerCase()];
    }
    return forwarded;
}

function proxyRequest(req, res) {
    if (req.url.split('?')[0] === '/omniplayr-fatal-state.json') {
        serveFatalState(res);
        return;
    }
    const upstream = http.request(upstreamOptions(req, forwardHeaders(req.headers)), incoming => {
        res.writeHead(incoming.statusCode, forwardHeaders(incoming.headers));
        incoming.on('error', () => res.destroy());
        incoming.pipe(res);
    });
    upstream.on('error', () => {
        if (res.headersSent) res.destroy();
        else res.writeHead(502).end();
    });
    res.on('close', () => {
        if (!res.writableFinished) upstream.destroy();
    });
    req.pipe(upstream);
}

function proxyUpgrade(req, socket, head) {
    const upstream = http.request(upstreamOptions(req, req.headers));
    upstream.on('upgrade', (incoming, upstreamSocket, upstreamHead) => {
        const lines = ['HTTP/1.1 ' + incoming.statusCode + ' ' + incoming.statusMessage];
        for (let i = 0; i < incoming.rawHeaders.length; i += 2) {
            lines.push(incoming.rawHeaders[i] + ': ' + incoming.rawHeaders[i + 1]);
        }
        socket.write(lines.join('\r\n') + '\r\n\r\n');
        socket.write(upstreamHead);
        upstreamSocket.write(head);
        upstreamSocket.on('error', () => socket.destroy());
        upstreamSocket.on('close', () => socket.destroy());
        socket.on('close', () => upstreamSocket.destroy());
        socket.pipe(upstreamSocket).pipe(socket);
    });
    upstream.on('response', incoming => {
        incoming.resume();
        socket.end('HTTP/1.1 ' + incoming.statusCode + ' ' + incoming.statusMessage +
            '\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
    });
    upstream.on('error', () => socket.destroy());
    socket.on('error', () => upstream.destroy());
    upstream.end();
}

function handle(conn) {
    conn.once('readable', () => {
        const peek = conn.read(1);
        if (!peek) {
            conn.destroy();
            return;
        }
        conn.unshift(peek);
        const server = peek[0] === 0x16 ? httpsServer : httpServer;
        server.emit('connection', conn);
    });
}

ensureCerts();

const cert = fs.readFileSync(CERT_FILE);
const key = fs.readFileSync(KEY_FILE);
const httpServer = http.createServer(proxyRequest);
const httpsServer = https.createServer({ cert, key }, proxyRequest);
httpServer.on('upgrade', proxyUpgrade);
httpsServer.on('upgrade', proxyUpgrade);

net.createServer(handle)
    .on('error', err => console.error('Proxy error:', err.message))
    .listen(PROXY_PORT, '0.0.0.0', () => {
        console.log('Proxy on :' + PROXY_PORT + ' (HTTP + HTTPS)');
    });
