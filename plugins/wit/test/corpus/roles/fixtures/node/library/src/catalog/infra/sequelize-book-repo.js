const { BaseRepository } = require('../../kernel/base-repository');
const { BookModel } = require('./models');

class SequelizeBookRepository extends BaseRepository {
  constructor() {
    super(BookModel);
  }

  async byIsbn(isbn) {
    return this.model.findOne({ where: { isbn } });
  }
}

module.exports = { SequelizeBookRepository };
