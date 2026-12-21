import { Controller, Get } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ApiProblems } from '../../../shared/http/api-docs.js';
import { CurrentUser, type AuthenticatedUser } from '../../../shared/http/auth.js';
import { ACCESS_TOKEN_SECURITY } from '../../../shared/http/swagger.js';
import { GetProfileUseCase } from '../application/use-cases/get-profile.use-case.js';
import { presentProfile, userProfileResponseSchema, type UserProfileResponse } from './identity.schemas.js';

@ApiTags('Usuários')
@ApiBearerAuth(ACCESS_TOKEN_SECURITY)
@Controller('users')
export class ProfileController {
  constructor(private readonly getProfile: GetProfileUseCase) {}

  @Get('me')
  @ApiOperation({ summary: 'Dados do usuário autenticado' })
  @ApiOkResponse({ standardSchema: userProfileResponseSchema })
  @ApiProblems(401)
  async me(@CurrentUser() user: AuthenticatedUser): Promise<UserProfileResponse> {
    return presentProfile(await this.getProfile.execute(user.id));
  }
}
