'use strict';

class Notifier {
  constructor(transport) {
    this.transport = transport;
    this.queue = [];
  }

  send(message) {
    if (!message || !message.to) throw new TypeError('message.to is required');
    this.queue.push(message);
    return this.flush();
  }

  schedule(message, at) {
    const delay = Math.max(0, at - Date.now());
    return setTimeout(() => this.send(message), delay);
  }

  flush() {
    const batch = this.queue.splice(0);
    return Promise.all(batch.map((m) => this.transport.deliver(m)));
  }
}

class BaseChannel {
  connect() {
    throw new Error('not implemented');
  }

  disconnect() {}

  publish(event) {
    this.connect();
    return this.write(JSON.stringify(event));
  }
}

module.exports = { Notifier, BaseChannel };
