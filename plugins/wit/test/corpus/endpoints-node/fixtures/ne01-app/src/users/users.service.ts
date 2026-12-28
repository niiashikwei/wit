import { Injectable } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';

type User = { id: string; name: string };

@Injectable()
export class UsersService {
  private readonly cache = new Map<string, User>();

  get(id: string) {
    return this.cache.get(id);
  }

  findAll(page: number) {
    return [...this.cache.values()].slice((page - 1) * 20, page * 20);
  }

  create(dto: Omit<User, 'id'>) {
    const user = { id: String(this.cache.size + 1), ...dto };
    this.cache.set(user.id, user);
    return user;
  }

  update(id: string, dto: Partial<User>) {
    return Object.assign(this.cache.get(id) ?? {}, dto);
  }

  remove(id: string) {
    this.cache.delete(id);
  }

  @Cron('0 * * * *')
  refresh() {
    this.cache.clear();
  }
}
