import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { DatabaseModule } from '../database/database.module';
import { AdvisorService } from './advisor.service';
import { AiController } from './ai.controller';
import { AiService } from './ai.service';

@Module({ imports: [DatabaseModule, AuthModule], controllers: [AiController], providers: [AiService, AdvisorService] })
export class AiModule {}
