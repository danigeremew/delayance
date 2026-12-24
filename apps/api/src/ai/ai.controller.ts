import {
  Body,
  BadRequestException,
  Controller,
  Get,
  HttpException,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { z } from 'zod';
import {
  aiSettingsSchema,
  officeAiRequestSchema,
  officeAiAcceptanceSchema,
} from '@delayance/validation';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { ProjectRoleGuard, type ProjectRequestUser } from '../rbac/project-role.guard';
import { RequireProjectRoles } from '../rbac/roles';
import { AiService } from './ai.service';
import { OfficeAiService } from './office-ai.service';

const createChatSchema = z.object({
  title: z.string().max(200).optional(),
});

const updateChatSchema = z.object({
  title: z.string().min(1).max(200).optional(),
  archive: z.boolean().optional(),
});

@ApiTags('ai')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, ProjectRoleGuard)
@Controller()
export class AiController {
  constructor(
    private readonly ai: AiService,
    private readonly officeAi: OfficeAiService,
  ) {}

  @Post('projects/:projectId/ai-settings/test')
  @RequireProjectRoles('editor')
  async testSettings(
    @Param('projectId') projectId: string,
    @Req() req: { user: ProjectRequestUser },
  ) {
    const { adapter, model } = await this.ai.resolveProvider(projectId, req.user.userId);
    try {
      await adapter.complete([{ role: 'user', content: 'Reply OK.' }], { model });
      return { ok: true, model };
    } catch (error) {
      throw new BadRequestException(
        error instanceof Error ? error.message : 'AI connection failed',
      );
    }
  }

  /**
   * Replies as JSON, or as server-sent events when asked to. Closing the connection cancels the
   * provider call. The event stream only starts with the first text, so earlier failures keep their
   * HTTP status.
   */
  @Post('projects/:projectId/documents/:documentId/office/ai')
  @RequireProjectRoles('viewer')
  async runOfficeAi(
    @Param('projectId') projectId: string,
    @Param('documentId') documentId: string,
    @Req() req: { user: ProjectRequestUser; headers: { accept?: string } },
    @Body(new ZodValidationPipe(officeAiRequestSchema)) body: z.infer<typeof officeAiRequestSchema>,
    @Res() res: Response,
  ) {
    const cancel = new AbortController();
    res.on('close', () => {
      if (!res.writableFinished) cancel.abort();
    });
    const send = (payload: unknown) => {
      if (!res.headersSent) {
        res.status(201);
        res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache, no-transform');
        res.setHeader('X-Accel-Buffering', 'no');
      }
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    };
    const streaming = req.headers.accept?.includes('text/event-stream');
    try {
      const result = await this.officeAi.run(
        projectId,
        documentId,
        req.user.userId,
        req.user.projectRole!,
        body,
        { signal: cancel.signal, ...(streaming ? { onEvent: send } : {}) },
      );
      if (!res.headersSent) return void res.status(201).json(result);
      send({ type: 'done', result });
      res.end();
    } catch (error) {
      if (cancel.signal.aborted) return void res.end();
      if (!res.headersSent) throw error;
      send({
        type: 'error',
        message: error instanceof HttpException ? error.message : 'AI request failed',
      });
      res.end();
    }
  }

  @Post('projects/:projectId/ai/proposals/:proposalId/office-accept')
  @RequireProjectRoles('contributor')
  authorizeOfficeAi(
    @Param('projectId') projectId: string,
    @Param('proposalId') proposalId: string,
    @Req() req: { user: ProjectRequestUser },
    @Body(new ZodValidationPipe(officeAiAcceptanceSchema))
    body: z.infer<typeof officeAiAcceptanceSchema>,
  ) {
    return this.officeAi.authorize(
      projectId,
      proposalId,
      req.user.userId,
      req.user.projectRole!,
      body.accessToken,
    );
  }

  @Post('projects/:projectId/ai/proposals/:proposalId/office-complete')
  @RequireProjectRoles('contributor')
  completeOfficeAi(
    @Param('projectId') projectId: string,
    @Param('proposalId') proposalId: string,
    @Req() req: { user: ProjectRequestUser },
    @Body(new ZodValidationPipe(officeAiAcceptanceSchema))
    body: z.infer<typeof officeAiAcceptanceSchema>,
  ) {
    return this.officeAi.authorize(
      projectId,
      proposalId,
      req.user.userId,
      req.user.projectRole!,
      body.accessToken,
      true,
    );
  }

  @Get('projects/:projectId/ai-settings')
  @RequireProjectRoles('viewer')
  getSettings(@Param('projectId') projectId: string, @Req() req: { user: ProjectRequestUser }) {
    return this.ai.getSettings(projectId, req.user.userId);
  }

  @Put('projects/:projectId/ai-settings')
  @RequireProjectRoles('editor')
  putSettings(
    @Param('projectId') projectId: string,
    @Body(new ZodValidationPipe(aiSettingsSchema)) body: z.infer<typeof aiSettingsSchema>,
    @Req() req: { user: ProjectRequestUser },
  ) {
    return this.ai.putSettings(projectId, body, req.user.userId, req.user.projectRole);
  }

  @Get('projects/:projectId/ai-settings/models')
  @RequireProjectRoles('editor')
  listModels(@Param('projectId') projectId: string, @Req() req: { user: ProjectRequestUser }) {
    return this.ai.listModels(projectId, req.user.userId);
  }

  @Get('projects/:projectId/documents/:documentId/ai/chats')
  @RequireProjectRoles('viewer')
  listChats(
    @Param('projectId') projectId: string,
    @Param('documentId') documentId: string,
    @Req() req: { user: ProjectRequestUser },
  ) {
    return this.ai.listChats(projectId, documentId, req.user.userId);
  }

  @Post('projects/:projectId/documents/:documentId/ai/chats')
  @RequireProjectRoles('viewer')
  createChat(
    @Param('projectId') projectId: string,
    @Param('documentId') documentId: string,
    @Req() req: { user: ProjectRequestUser },
    @Body(new ZodValidationPipe(createChatSchema)) body: z.infer<typeof createChatSchema>,
  ) {
    return this.ai.createChat({
      projectId,
      documentId,
      userId: req.user.userId,
      title: body.title,
    });
  }

  @Patch('projects/:projectId/ai/chats/:chatId')
  @RequireProjectRoles('viewer')
  updateChat(
    @Param('projectId') projectId: string,
    @Param('chatId') chatId: string,
    @Body(new ZodValidationPipe(updateChatSchema)) body: z.infer<typeof updateChatSchema>,
    @Req() req: { user: ProjectRequestUser },
  ) {
    return this.ai.updateChat({
      projectId,
      userId: req.user.userId,
      chatId,
      title: body.title,
      archive: body.archive,
    });
  }

  @Get('projects/:projectId/documents/:documentId/ai/proposals')
  @RequireProjectRoles('viewer')
  list(
    @Param('projectId') projectId: string,
    @Param('documentId') documentId: string,
    @Req() req: { user: ProjectRequestUser },
    @Query('chatId') chatId?: string,
  ) {
    return this.ai.listProposals(projectId, documentId, req.user.userId, chatId);
  }

  @Get('projects/:projectId/ai/proposals/:proposalId')
  @RequireProjectRoles('viewer')
  get(
    @Param('projectId') projectId: string,
    @Param('proposalId') proposalId: string,
    @Req() req: { user: ProjectRequestUser },
  ) {
    return this.ai.getProposal(projectId, proposalId, req.user.userId);
  }

  @Post('projects/:projectId/ai/proposals/:proposalId/reject')
  @RequireProjectRoles('contributor')
  reject(
    @Param('projectId') projectId: string,
    @Param('proposalId') proposalId: string,
    @Req() req: { user: ProjectRequestUser },
  ) {
    return this.ai.rejectProposal(projectId, proposalId, req.user.userId);
  }
}
