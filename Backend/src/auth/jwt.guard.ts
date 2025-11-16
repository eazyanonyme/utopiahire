import { Injectable, ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';

@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest();
    
    // Allow OPTIONS requests (CORS preflight) to pass through without authentication
    if (request.method === 'OPTIONS') {
      return true;
    }
    
    return super.canActivate(context);
  }

  handleRequest(err: any, user: any, info: any) {
    if (err || !user) {
      console.error('JWT Auth failed:', { err, info, hasUser: !!user });
      throw err || new UnauthorizedException('Invalid or missing authentication token');
    }
    return user;
  }
}


