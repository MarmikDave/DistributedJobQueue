import {
  Injectable,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import * as bcrypt from 'bcrypt';
import { v4 as uuidv4 } from 'uuid';
import { User } from '../../infrastructure/database/entities/user.entity';
import { CreateUserDto, UpdateUserDto } from './dto/users.dto';

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
  ) {}

  async findAll(tenantId: string): Promise<User[]> {
    return this.userRepo.find({
      where: { tenantId },
      order: { email: 'ASC' },
    });
  }

  async create(tenantId: string, dto: CreateUserDto): Promise<User> {
    const email = dto.email.toLowerCase();
    const existing = await this.userRepo.findOne({
      where: { tenantId, email },
    });
    if (existing) {
      throw new ConflictException(
        `User with email "${email}" already exists in this tenant`,
      );
    }

    const passwordHash = await bcrypt.hash(dto.password, 12);
    const user = new User();
    user.id = uuidv4();
    user.tenantId = tenantId;
    user.email = email;
    user.passwordHash = passwordHash;
    user.role = dto.role;
    user.isActive = true;

    return this.userRepo.save(user);
  }

  async update(
    tenantId: string,
    id: string,
    dto: UpdateUserDto,
  ): Promise<User> {
    const user = await this.userRepo.findOne({ where: { id, tenantId } });
    if (!user) {
      throw new NotFoundException(`User with ID ${id} not found`);
    }

    if (dto.role !== undefined) {
      user.role = dto.role;
    }
    if (dto.isActive !== undefined) {
      user.isActive = dto.isActive;
    }

    return this.userRepo.save(user);
  }

  async remove(tenantId: string, id: string): Promise<void> {
    const user = await this.userRepo.findOne({ where: { id, tenantId } });
    if (!user) {
      throw new NotFoundException(`User with ID ${id} not found`);
    }
    await this.userRepo.remove(user);
  }
}
