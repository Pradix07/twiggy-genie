import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { SuggestionsController } from './suggestions.controller';
import { SuggestionsService } from './suggestions.service';
import { WeatherService } from './weather.service';

@Module({
  imports: [AuthModule],
  controllers: [SuggestionsController],
  providers: [SuggestionsService, WeatherService],
  exports: [SuggestionsService],
})
export class SuggestionsModule {}
