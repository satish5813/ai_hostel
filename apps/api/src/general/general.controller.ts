import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles, WARDENS } from '../auth/decorators.js';
import { EXECUTIVES } from '../exec/exec.controller.js';
import type { AuthUser } from '../auth/auth.types.js';
import { GeneralService } from './general.service.js';

@ApiTags('GEN · screens everyone has')
@ApiBearerAuth()
@Controller()
export class GeneralController {
  constructor(private svc: GeneralService) {}

  /** GEN-01 My profile and contacts */
  @Get('me/profile') profile(@CurrentUser() u: AuthUser) { return this.svc.profile(u); }
  /** GEN-02 Notifications */
  @Get('notifications') notifications(@CurrentUser() u: AuthUser) { return this.svc.notifications(u); }
  /** RPT-07 Occupancy, fees and dues */
  @Roles('Warden', 'Chief_Warden', 'Director_Hostels', 'Accounts_Section', 'Pro_VC_Finance')
  @Get('reports/occupancy-fees-dues') rpt07(@CurrentUser() u: AuthUser) { return this.svc.reportOccupancyFeesDues(u); }

  /** Occupied and vacated card: leaders see every residency, Chief and Floor Managers their own */
  @Roles(...WARDENS, ...EXECUTIVES, 'Office_Staff', 'Room_Allotment')
  @Get('reports/occupancy-card') occupancyCard(@CurrentUser() u: AuthUser, @Query('facility_id') f?: string) { return this.svc.occupancyCard(u, f || undefined); }
  @Roles(...WARDENS, ...EXECUTIVES, 'Office_Staff', 'Room_Allotment')
  @Get('reports/vacated') vacated(@CurrentUser() u: AuthUser, @Query('facility_id') f: string, @Query('zone_id') z?: string, @Query('days') d?: string) {
    return this.svc.vacatedStudents(u, f, z || undefined, d && /^\d{1,3}$/.test(d) ? Number(d) : undefined);
  }

  /** First-year results card: the I-year backlogs of first-year residents, by residency and floor */
  @Roles(...WARDENS, ...EXECUTIVES, 'Office_Staff', 'Room_Allotment')
  @Get('reports/first-year') firstYear(@CurrentUser() u: AuthUser, @Query('facility_id') f?: string) { return this.svc.firstYearCard(u, f || undefined); }
  @Roles(...WARDENS, ...EXECUTIVES, 'Office_Staff', 'Room_Allotment')
  @Get('reports/first-year/students') firstYearStudents(@CurrentUser() u: AuthUser, @Query('facility_id') f: string, @Query('zone_id') z?: string, @Query('only') o?: string) {
    return this.svc.firstYearStudents(u, f, z || undefined, o && /^(backlogs|detained|failed|gp_mp|low_cgpa|all)$/.test(o) ? o : undefined);
  }
}
