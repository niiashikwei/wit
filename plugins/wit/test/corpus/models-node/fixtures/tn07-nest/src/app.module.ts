import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Photo } from './photos/entities/photo.entity';
import { Profile } from './users/entities/profile.entity';
import { User } from './users/entities/user.entity';
import { UsersModule } from './users/users.module';

@Module({
  imports: [
    TypeOrmModule.forRoot({
      type: 'postgres',
      url: process.env.DATABASE_URL,
      entities: [User, Profile, Photo],
      synchronize: false,
    }),
    UsersModule,
  ],
})
export class AppModule {}
