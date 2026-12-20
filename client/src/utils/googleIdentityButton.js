// Google requires one initialize call per page. Keep its callback current across
// React StrictMode mounts and navigation between login and registration.
const clients = new WeakMap();

export function mountGoogleIdentityButton({ identity, clientId, container, text, onSuccess, onError }) {
  let client = clients.get(identity);
  if (client && client.clientId !== clientId) throw new Error("Google client configuration changed. Reload the page.");
  const handler = { onSuccess, onError };
  if (!client) {
    client = { clientId, handler: null };
    identity.initialize({ client_id: clientId, auto_select: false, callback: response => {
      const current = client.handler;
      if (!current) return;
      if (!response?.credential) return current.onError?.();
      current.onSuccess?.(response);
    } });
    clients.set(identity, client);
  }
  client.handler = handler;
  identity.renderButton(container, { theme: "outline", shape: "rectangular", size: "large", text });
  return () => {
    if (client.handler === handler) client.handler = null;
    container.replaceChildren();
  };
}
