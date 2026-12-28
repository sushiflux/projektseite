// Where the web server runs. On the PC nothing is set; image/nginx.conf sets both for the server image.
/** Server image: there is no PC next to it, so no open list to ask. What the Zentrale wrote about the projects counts instead. */
const server = () => process.env.BETRIEB === 'server';
const pruefer = () => process.env.PRUEFER_ADRESSE || 'http://pruefer:8080';

export default { server, pruefer };
