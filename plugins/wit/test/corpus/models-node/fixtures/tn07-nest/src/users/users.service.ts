import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CreateUserDto } from './dto/create-user.dto';
import { User } from './entities/user.entity';

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User)
    private readonly users: Repository<User>,
  ) {}

  findOne(id: number): Promise<User | null> {
    return this.users.findOneBy({ id });
  }

  create(dto: CreateUserDto): Promise<User> {
    return this.users.save(this.users.create(dto));
  }
}
