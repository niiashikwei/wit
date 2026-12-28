'use strict';

const { Notifier, BaseChannel } = require('./notifier');

/** Used when notifications are switched off for a tenant. */
class SilentNotifier extends Notifier {
  send() {}

  flush() {}
}

class SmsNotifier extends Notifier {
  schedule(message, at) {
    throw new Error('SMS scheduling is not implemented yet');
  }
}

class EmailNotifier extends Notifier {
  send(message) {
    if (message.broadcast) throw new Error('broadcast is not supported by email');
    return this.transport.deliver({ ...message, channel: 'email' });
  }
}

class SlackChannel extends BaseChannel {
  connect() {
    throw new Error('not implemented');
  }
}

class WebhookChannel extends BaseChannel {
  connect() {}

  disconnect() {}
}

class NoCache {
  get() {
    return undefined;
  }

  set() {}
}

module.exports = { SilentNotifier, SmsNotifier, EmailNotifier, SlackChannel, WebhookChannel, NoCache };
