export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.18"
  }
  public: {
    Tables: {
      agent_missions: {
        Row: {
          agent: string
          archived_at: string | null
          created_at: string
          created_by: string
          enabled: boolean
          goal: string
          id: string
          interval_hours: number | null
          last_enqueued_at: string | null
          last_run_id: string | null
          last_skip_reason: string | null
          last_skipped_at: string | null
          max_steps: number
          name: string
          next_run_at: string | null
          organization_id: string
          owner_id: string
          run_hour: number | null
          run_minute: number | null
          run_weekday: number | null
          schedule_kind: string
          timezone: string
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          agent: string
          archived_at?: string | null
          created_at?: string
          created_by: string
          enabled?: boolean
          goal: string
          id?: string
          interval_hours?: number | null
          last_enqueued_at?: string | null
          last_run_id?: string | null
          last_skip_reason?: string | null
          last_skipped_at?: string | null
          max_steps: number
          name: string
          next_run_at?: string | null
          organization_id: string
          owner_id: string
          run_hour?: number | null
          run_minute?: number | null
          run_weekday?: number | null
          schedule_kind: string
          timezone?: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          agent?: string
          archived_at?: string | null
          created_at?: string
          created_by?: string
          enabled?: boolean
          goal?: string
          id?: string
          interval_hours?: number | null
          last_enqueued_at?: string | null
          last_run_id?: string | null
          last_skip_reason?: string | null
          last_skipped_at?: string | null
          max_steps?: number
          name?: string
          next_run_at?: string | null
          organization_id?: string
          owner_id?: string
          run_hour?: number | null
          run_minute?: number | null
          run_weekday?: number | null
          schedule_kind?: string
          timezone?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      agent_model_usage: {
        Row: {
          cost_usd: number
          created_at: string
          id: number
          input_tokens: number
          model: string
          organization_id: string
          output_tokens: number
          phase: string
          run_id: string
        }
        Insert: {
          cost_usd: number
          created_at?: string
          id?: number
          input_tokens: number
          model: string
          organization_id: string
          output_tokens: number
          phase: string
          run_id: string
        }
        Update: {
          cost_usd?: number
          created_at?: string
          id?: number
          input_tokens?: number
          model?: string
          organization_id?: string
          output_tokens?: number
          phase?: string
          run_id?: string
        }
        Relationships: []
      }
      agent_runs: {
        Row: {
          agent: string
          cancel_reason: string | null
          cancelled_by: string | null
          claimed_at: string | null
          created_at: string
          created_by: string
          error_code: string | null
          finished_at: string | null
          goal: string
          id: string
          max_steps: number
          mission_id: string | null
          organization_id: string
          outcome: Json | null
          started_at: string | null
          status: string
          step_count: number
        }
        Insert: {
          agent: string
          cancel_reason?: string | null
          cancelled_by?: string | null
          claimed_at?: string | null
          created_at?: string
          created_by: string
          error_code?: string | null
          finished_at?: string | null
          goal: string
          id?: string
          max_steps: number
          mission_id?: string | null
          organization_id: string
          outcome?: Json | null
          started_at?: string | null
          status?: string
          step_count?: number
        }
        Update: {
          agent?: string
          cancel_reason?: string | null
          cancelled_by?: string | null
          claimed_at?: string | null
          created_at?: string
          created_by?: string
          error_code?: string | null
          finished_at?: string | null
          goal?: string
          id?: string
          max_steps?: number
          mission_id?: string | null
          organization_id?: string
          outcome?: Json | null
          started_at?: string | null
          status?: string
          step_count?: number
        }
        Relationships: []
      }
      agent_settings: {
        Row: {
          kill_changed_at: string | null
          kill_changed_by: string | null
          kill_reason: string | null
          kill_switch: boolean
          max_runs_per_day: number
          max_steps_per_run: number
          organization_id: string
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          kill_changed_at?: string | null
          kill_changed_by?: string | null
          kill_reason?: string | null
          kill_switch?: boolean
          max_runs_per_day?: number
          max_steps_per_run?: number
          organization_id: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          kill_changed_at?: string | null
          kill_changed_by?: string | null
          kill_reason?: string | null
          kill_switch?: boolean
          max_runs_per_day?: number
          max_steps_per_run?: number
          organization_id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      agent_steps: {
        Row: {
          created_at: string
          detail: string | null
          id: number
          input: Json
          organization_id: string
          output: Json
          phase: string
          run_id: string
          seq: number
          status: string
          tool: string | null
        }
        Insert: {
          created_at?: string
          detail?: string | null
          id?: number
          input?: Json
          organization_id: string
          output?: Json
          phase: string
          run_id: string
          seq: number
          status: string
          tool?: string | null
        }
        Update: {
          created_at?: string
          detail?: string | null
          id?: number
          input?: Json
          organization_id?: string
          output?: Json
          phase?: string
          run_id?: string
          seq?: number
          status?: string
          tool?: string | null
        }
        Relationships: []
      }
      agent_tool_grants: {
        Row: {
          granted_at: string
          granted_by: string
          organization_id: string
          tool: string
        }
        Insert: {
          granted_at?: string
          granted_by: string
          organization_id: string
          tool: string
        }
        Update: {
          granted_at?: string
          granted_by?: string
          organization_id?: string
          tool?: string
        }
        Relationships: []
      }
      ad_campaign_daily_metrics: {
        Row: {
          campaign_external_id: string
          clicks: number
          connection_id: string
          conversions: number
          created_at: string
          currency: string
          domain: Database["public"]["Enums"]["smkon_revenue_domain"]
          external_event_id: string | null
          id: string
          impressions: number
          metric_date: string
          organization_id: string
          spend: number
        }
        Insert: {
          campaign_external_id: string
          clicks?: number
          connection_id: string
          conversions?: number
          created_at?: string
          currency: string
          domain?: Database["public"]["Enums"]["smkon_revenue_domain"]
          external_event_id?: string | null
          id?: string
          impressions?: number
          metric_date: string
          organization_id: string
          spend?: number
        }
        Update: {
          campaign_external_id?: string
          clicks?: number
          connection_id?: string
          conversions?: number
          created_at?: string
          currency?: string
          domain?: Database["public"]["Enums"]["smkon_revenue_domain"]
          external_event_id?: string | null
          id?: string
          impressions?: number
          metric_date?: string
          organization_id?: string
          spend?: number
        }
        Relationships: [
          {
            foreignKeyName: "ad_campaign_daily_metrics_connection_id_organization_id_do_fkey"
            columns: ["connection_id", "organization_id", "domain"]
            isOneToOne: false
            referencedRelation: "source_connections"
            referencedColumns: ["id", "organization_id", "domain"]
          },
          {
            foreignKeyName: "ad_campaign_daily_metrics_external_event_id_organization_i_fkey"
            columns: ["external_event_id", "organization_id", "domain"]
            isOneToOne: false
            referencedRelation: "external_events"
            referencedColumns: ["id", "organization_id", "domain"]
          },
          {
            foreignKeyName: "ad_campaign_daily_metrics_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      affiliate_clicks: {
        Row: {
          click_reference: string
          clicked_at: string
          connection_id: string
          created_at: string
          destination_host: string
          domain: Database["public"]["Enums"]["smkon_revenue_domain"]
          id: string
          organization_id: string
          tracking_id: string
        }
        Insert: {
          click_reference: string
          clicked_at: string
          connection_id: string
          created_at?: string
          destination_host: string
          domain?: Database["public"]["Enums"]["smkon_revenue_domain"]
          id?: string
          organization_id: string
          tracking_id: string
        }
        Update: {
          click_reference?: string
          clicked_at?: string
          connection_id?: string
          created_at?: string
          destination_host?: string
          domain?: Database["public"]["Enums"]["smkon_revenue_domain"]
          id?: string
          organization_id?: string
          tracking_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "affiliate_clicks_connection_id_organization_id_domain_fkey"
            columns: ["connection_id", "organization_id", "domain"]
            isOneToOne: false
            referencedRelation: "source_connections"
            referencedColumns: ["id", "organization_id", "domain"]
          },
          {
            foreignKeyName: "affiliate_clicks_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      affiliate_commission_status_history: {
        Row: {
          changed_at: string
          changed_by: string | null
          commission_amount: number | null
          conversion_id: string
          currency: string
          from_status: string | null
          id: number
          organization_id: string
          to_status: string
        }
        Insert: {
          changed_at?: string
          changed_by?: string | null
          commission_amount?: number | null
          conversion_id: string
          currency: string
          from_status?: string | null
          id?: never
          organization_id: string
          to_status: string
        }
        Update: {
          changed_at?: string
          changed_by?: string | null
          commission_amount?: number | null
          conversion_id?: string
          currency?: string
          from_status?: string | null
          id?: never
          organization_id?: string
          to_status?: string
        }
        Relationships: [
          {
            foreignKeyName: "affiliate_commission_status_history_conversion_id_fkey"
            columns: ["conversion_id"]
            isOneToOne: false
            referencedRelation: "affiliate_conversions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "affiliate_commission_status_history_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      affiliate_conversions: {
        Row: {
          commission_amount: number | null
          connection_id: string
          created_at: string
          currency: string
          domain: Database["public"]["Enums"]["smkon_revenue_domain"]
          external_conversion_id: string
          external_event_id: string | null
          id: string
          occurred_at: string
          order_amount: number | null
          organization_id: string
          provider: string
          status: Database["public"]["Enums"]["smkon_commission_status"]
          tracking_id: string | null
          updated_at: string
        }
        Insert: {
          commission_amount?: number | null
          connection_id: string
          created_at?: string
          currency: string
          domain?: Database["public"]["Enums"]["smkon_revenue_domain"]
          external_conversion_id: string
          external_event_id?: string | null
          id?: string
          occurred_at: string
          order_amount?: number | null
          organization_id: string
          provider: string
          status?: Database["public"]["Enums"]["smkon_commission_status"]
          tracking_id?: string | null
          updated_at?: string
        }
        Update: {
          commission_amount?: number | null
          connection_id?: string
          created_at?: string
          currency?: string
          domain?: Database["public"]["Enums"]["smkon_revenue_domain"]
          external_conversion_id?: string
          external_event_id?: string | null
          id?: string
          occurred_at?: string
          order_amount?: number | null
          organization_id?: string
          provider?: string
          status?: Database["public"]["Enums"]["smkon_commission_status"]
          tracking_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "affiliate_conversions_connection_id_organization_id_domain_fkey"
            columns: ["connection_id", "organization_id", "domain"]
            isOneToOne: false
            referencedRelation: "source_connections"
            referencedColumns: ["id", "organization_id", "domain"]
          },
          {
            foreignKeyName: "affiliate_conversions_external_event_id_fkey"
            columns: ["external_event_id"]
            isOneToOne: false
            referencedRelation: "external_events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "affiliate_conversions_external_event_id_organization_id_do_fkey"
            columns: ["external_event_id", "organization_id", "domain"]
            isOneToOne: false
            referencedRelation: "external_events"
            referencedColumns: ["id", "organization_id", "domain"]
          },
          {
            foreignKeyName: "affiliate_conversions_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      audit_log: {
        Row: {
          action: string
          actor_id: string | null
          id: number
          new_data: Json | null
          occurred_at: string
          old_data: Json | null
          organization_id: string | null
          record_id: string | null
          table_name: string
        }
        Insert: {
          action: string
          actor_id?: string | null
          id?: never
          new_data?: Json | null
          occurred_at?: string
          old_data?: Json | null
          organization_id?: string | null
          record_id?: string | null
          table_name: string
        }
        Update: {
          action?: string
          actor_id?: string | null
          id?: never
          new_data?: Json | null
          occurred_at?: string
          old_data?: Json | null
          organization_id?: string | null
          record_id?: string | null
          table_name?: string
        }
        Relationships: []
      }
      consent_events: {
        Row: {
          action: string
          channel: string
          contact_id: string
          created_at: string
          evidence_ref: string | null
          evidence_type: string
          id: string
          occurred_at: string
          organization_id: string
          purpose: string
          recorded_by: string
        }
        Insert: {
          action: string
          channel: string
          contact_id: string
          created_at?: string
          evidence_ref?: string | null
          evidence_type: string
          id?: string
          occurred_at: string
          organization_id: string
          purpose: string
          recorded_by: string
        }
        Update: {
          action?: string
          channel?: string
          contact_id?: string
          created_at?: string
          evidence_ref?: string | null
          evidence_type?: string
          id?: string
          occurred_at?: string
          organization_id?: string
          purpose?: string
          recorded_by?: string
        }
        Relationships: []
      }
      contacts: {
        Row: {
          anonymized_at: string | null
          anonymized_by: string | null
          created_at: string
          created_by: string
          display_name: string | null
          email: string | null
          id: string
          last_activity_at: string
          legal_basis: string
          organization_id: string
          phone: string | null
          purpose: string
          source: string
          source_detail: string | null
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          anonymized_at?: string | null
          anonymized_by?: string | null
          created_at?: string
          created_by: string
          display_name?: string | null
          email?: string | null
          id?: string
          last_activity_at?: string
          legal_basis: string
          organization_id: string
          phone?: string | null
          purpose: string
          source: string
          source_detail?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          anonymized_at?: string | null
          anonymized_by?: string | null
          created_at?: string
          created_by?: string
          display_name?: string | null
          email?: string | null
          id?: string
          last_activity_at?: string
          legal_basis?: string
          organization_id?: string
          phone?: string | null
          purpose?: string
          source?: string
          source_detail?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      content_approvals: {
        Row: {
          content_hash: string
          content_item_id: string
          decided_at: string
          decided_by: string
          decision: string
          id: string
          note: string | null
          organization_id: string
          version: number
        }
        Insert: {
          content_hash: string
          content_item_id: string
          decided_at?: string
          decided_by: string
          decision: string
          id?: string
          note?: string | null
          organization_id: string
          version: number
        }
        Update: {
          content_hash?: string
          content_item_id?: string
          decided_at?: string
          decided_by?: string
          decision?: string
          id?: string
          note?: string | null
          organization_id?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "content_approvals_content_item_id_fkey"
            columns: ["content_item_id"]
            isOneToOne: false
            referencedRelation: "content_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "content_approvals_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      content_items: {
        Row: {
          approved_at: string | null
          approved_by: string | null
          agent_run_id: string | null
          approved_version: number | null
          asset_url: string
          caption: string
          channels: string[]
          content_hash: string
          created_at: string
          created_by: string
          cta: string
          hashtags: string
          id: string
          media_asset_id: string | null
          organization_id: string
          product: string
          rights_confirmed: boolean
          scene: Json | null
          script: string
          source_url: string
          status: string
          title: string
          updated_at: string
          version: number
        }
        Insert: {
          approved_at?: string | null
          approved_by?: string | null
          agent_run_id?: string | null
          approved_version?: number | null
          asset_url?: string
          caption?: string
          channels?: string[]
          content_hash?: string
          created_at?: string
          created_by: string
          cta?: string
          hashtags?: string
          id?: string
          media_asset_id?: string | null
          organization_id: string
          product?: string
          rights_confirmed?: boolean
          scene?: Json | null
          script?: string
          source_url?: string
          status?: string
          title: string
          updated_at?: string
          version?: number
        }
        Update: {
          approved_at?: string | null
          approved_by?: string | null
          agent_run_id?: string | null
          approved_version?: number | null
          asset_url?: string
          caption?: string
          channels?: string[]
          content_hash?: string
          created_at?: string
          created_by?: string
          cta?: string
          hashtags?: string
          id?: string
          media_asset_id?: string | null
          organization_id?: string
          product?: string
          rights_confirmed?: boolean
          scene?: Json | null
          script?: string
          source_url?: string
          status?: string
          title?: string
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "content_items_agent_run_id_fkey"
            columns: ["agent_run_id"]
            isOneToOne: false
            referencedRelation: "agent_runs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "content_items_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      content_versions: {
        Row: {
          content_hash: string
          content_item_id: string
          created_at: string
          created_by: string | null
          id: string
          organization_id: string
          snapshot: Json
          version: number
        }
        Insert: {
          content_hash: string
          content_item_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          organization_id: string
          snapshot: Json
          version: number
        }
        Update: {
          content_hash?: string
          content_item_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          organization_id?: string
          snapshot?: Json
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "content_versions_content_item_id_fkey"
            columns: ["content_item_id"]
            isOneToOne: false
            referencedRelation: "content_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "content_versions_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      creator_references: {
        Row: {
          archived_at: string | null
          archived_by: string | null
          author_name: string | null
          author_url: string | null
          created_at: string
          created_by: string
          external_id: string | null
          hook_tags: string[]
          hook_text: string | null
          id: string
          metadata_fetched_at: string | null
          metadata_source: string
          notes: string | null
          organization_id: string
          platform: string
          product_id: string | null
          provider_name: string | null
          structure_notes: string | null
          title: string | null
          updated_at: string
          url: string
          usage: string
        }
        Insert: {
          archived_at?: string | null
          archived_by?: string | null
          author_name?: string | null
          author_url?: string | null
          created_at?: string
          created_by?: string
          external_id?: string | null
          hook_tags?: string[]
          hook_text?: string | null
          id?: string
          metadata_fetched_at?: string | null
          metadata_source?: string
          notes?: string | null
          organization_id: string
          platform: string
          product_id?: string | null
          provider_name?: string | null
          structure_notes?: string | null
          title?: string | null
          updated_at?: string
          url: string
          usage?: string
        }
        Update: {
          archived_at?: string | null
          archived_by?: string | null
          author_name?: string | null
          author_url?: string | null
          created_at?: string
          created_by?: string
          external_id?: string | null
          hook_tags?: string[]
          hook_text?: string | null
          id?: string
          metadata_fetched_at?: string | null
          metadata_source?: string
          notes?: string | null
          organization_id?: string
          platform?: string
          product_id?: string | null
          provider_name?: string | null
          structure_notes?: string | null
          title?: string | null
          updated_at?: string
          url?: string
          usage?: string
        }
        Relationships: []
      }
      data_subject_requests: {
        Row: {
          contact_id: string
          created_at: string
          created_by: string
          details: string | null
          due_at: string
          id: string
          kind: string
          organization_id: string
          received_at: string
          received_via: string
          resolution_note: string | null
          resolved_at: string | null
          resolved_by: string | null
          status: string
        }
        Insert: {
          contact_id: string
          created_at?: string
          created_by: string
          details?: string | null
          due_at: string
          id?: string
          kind: string
          organization_id: string
          received_at: string
          received_via: string
          resolution_note?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          status?: string
        }
        Update: {
          contact_id?: string
          created_at?: string
          created_by?: string
          details?: string | null
          due_at?: string
          id?: string
          kind?: string
          organization_id?: string
          received_at?: string
          received_via?: string
          resolution_note?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          status?: string
        }
        Relationships: []
      }
      external_action_requests: {
        Row: {
          action: string
          approved_hash: string | null
          decided_at: string | null
          decided_by: string | null
          decision_note: string | null
          error_code: string | null
          executed_at: string | null
          external_ref: string | null
          id: string
          organization_id: string
          payload: Json
          payload_hash: string
          requested_at: string
          requested_by: string
          social_account_id: string
          status: string
        }
        Insert: {
          action: string
          approved_hash?: string | null
          decided_at?: string | null
          decided_by?: string | null
          decision_note?: string | null
          error_code?: string | null
          executed_at?: string | null
          external_ref?: string | null
          id?: string
          organization_id: string
          payload: Json
          payload_hash: string
          requested_at?: string
          requested_by: string
          social_account_id: string
          status?: string
        }
        Update: {
          action?: string
          approved_hash?: string | null
          decided_at?: string | null
          decided_by?: string | null
          decision_note?: string | null
          error_code?: string | null
          executed_at?: string | null
          external_ref?: string | null
          id?: string
          organization_id?: string
          payload?: Json
          payload_hash?: string
          requested_at?: string
          requested_by?: string
          social_account_id?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "external_action_requests_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "external_action_requests_social_account_id_organization_id_fkey"
            columns: ["social_account_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "social_accounts"
            referencedColumns: ["id", "organization_id"]
          },
        ]
      }
      external_events: {
        Row: {
          connection_id: string
          created_at: string
          domain: Database["public"]["Enums"]["smkon_revenue_domain"]
          event_type: string
          external_id: string
          id: string
          normalization_version: number
          occurred_at: string | null
          source_updated_at: string | null
          organization_id: string
          payload_hash: string
          provider: string
          received_at: string
        }
        Insert: {
          connection_id: string
          created_at?: string
          domain: Database["public"]["Enums"]["smkon_revenue_domain"]
          event_type: string
          external_id: string
          id?: string
          normalization_version?: number
          occurred_at?: string | null
          source_updated_at?: string | null
          organization_id: string
          payload_hash: string
          provider: string
          received_at?: string
        }
        Update: {
          connection_id?: string
          created_at?: string
          domain?: Database["public"]["Enums"]["smkon_revenue_domain"]
          event_type?: string
          external_id?: string
          id?: string
          normalization_version?: number
          occurred_at?: string | null
          source_updated_at?: string | null
          organization_id?: string
          payload_hash?: string
          provider?: string
          received_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "external_events_connection_id_organization_id_domain_fkey"
            columns: ["connection_id", "organization_id", "domain"]
            isOneToOne: false
            referencedRelation: "source_connections"
            referencedColumns: ["id", "organization_id", "domain"]
          },
          {
            foreignKeyName: "external_events_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      financial_ledger_entries: {
        Row: {
          amount: number
          created_at: string
          currency: string
          domain: Database["public"]["Enums"]["smkon_revenue_domain"]
          effective_at: string
          entry_type: string
          id: string
          organization_id: string
          source_id: string
          source_table: string
        }
        Insert: {
          amount: number
          created_at?: string
          currency: string
          domain: Database["public"]["Enums"]["smkon_revenue_domain"]
          effective_at: string
          entry_type: string
          id?: string
          organization_id: string
          source_id: string
          source_table: string
        }
        Update: {
          amount?: number
          created_at?: string
          currency?: string
          domain?: Database["public"]["Enums"]["smkon_revenue_domain"]
          effective_at?: string
          entry_type?: string
          id?: string
          organization_id?: string
          source_id?: string
          source_table?: string
        }
        Relationships: [
          {
            foreignKeyName: "financial_ledger_entries_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      organization_members: {
        Row: {
          created_at: string
          organization_id: string
          role: string
          user_id: string
        }
        Insert: {
          created_at?: string
          organization_id: string
          role: string
          user_id: string
        }
        Update: {
          created_at?: string
          organization_id?: string
          role?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "organization_members_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      media_assets: {
        Row: {
          archived_at: string | null
          archived_by: string | null
          created_at: string
          id: string
          kind: string
          mime_type: string
          organization_id: string
          original_name: string
          size_bytes: number
          storage_path: string
          uploaded_by: string
        }
        Insert: {
          archived_at?: string | null
          archived_by?: string | null
          created_at?: string
          id?: string
          kind: string
          mime_type: string
          organization_id: string
          original_name: string
          size_bytes: number
          storage_path: string
          uploaded_by: string
        }
        Update: {
          archived_at?: string | null
          archived_by?: string | null
          created_at?: string
          id?: string
          kind?: string
          mime_type?: string
          organization_id?: string
          original_name?: string
          size_bytes?: number
          storage_path?: string
          uploaded_by?: string
        }
        Relationships: []
      }
      media_licenses: {
        Row: {
          allows_commercial_use: boolean
          allows_modification: boolean
          created_at: string
          id: string
          license_type: string
          licensor: string
          media_asset_id: string
          notes: string | null
          organization_id: string
          proof_url: string | null
          recorded_by: string
          revoke_reason: string | null
          revoked_at: string | null
          revoked_by: string | null
          territory: string
          valid_from: string
          valid_until: string | null
        }
        Insert: {
          allows_commercial_use: boolean
          allows_modification: boolean
          created_at?: string
          id?: string
          license_type: string
          licensor: string
          media_asset_id: string
          notes?: string | null
          organization_id: string
          proof_url?: string | null
          recorded_by?: string
          revoke_reason?: string | null
          revoked_at?: string | null
          revoked_by?: string | null
          territory?: string
          valid_from?: string
          valid_until?: string | null
        }
        Update: {
          allows_commercial_use?: boolean
          allows_modification?: boolean
          created_at?: string
          id?: string
          license_type?: string
          licensor?: string
          media_asset_id?: string
          notes?: string | null
          organization_id?: string
          proof_url?: string | null
          recorded_by?: string
          revoke_reason?: string | null
          revoked_at?: string | null
          revoked_by?: string | null
          territory?: string
          valid_from?: string
          valid_until?: string | null
        }
        Relationships: []
      }
      organization_invitations: {
        Row: {
          accepted_at: string | null
          accepted_by: string | null
          created_at: string
          email: string
          expires_at: string
          id: string
          invited_by: string
          organization_id: string
          revoked_at: string | null
          revoked_by: string | null
          role: string
          token_hash: string
        }
        Insert: {
          accepted_at?: string | null
          accepted_by?: string | null
          created_at?: string
          email: string
          expires_at?: string
          id?: string
          invited_by: string
          organization_id: string
          revoked_at?: string | null
          revoked_by?: string | null
          role: string
          token_hash: string
        }
        Update: {
          accepted_at?: string | null
          accepted_by?: string | null
          created_at?: string
          email?: string
          expires_at?: string
          id?: string
          invited_by?: string
          organization_id?: string
          revoked_at?: string | null
          revoked_by?: string | null
          role?: string
          token_hash?: string
        }
        Relationships: [
          {
            foreignKeyName: "organization_invitations_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      organizations: {
        Row: {
          created_at: string
          created_by: string
          id: string
          name: string
          slug: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          created_by: string
          id?: string
          name: string
          slug: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string
          id?: string
          name?: string
          slug?: string
          updated_at?: string
        }
        Relationships: []
      }
      product_evidence: {
        Row: {
          captured_by: string
          claim: string
          created_at: string
          id: string
          kind: string
          observed_at: string
          organization_id: string
          product_id: string
          review_note: string | null
          review_status: string
          reviewed_at: string | null
          reviewed_by: string | null
          source_url: string
          value: number | null
        }
        Insert: {
          captured_by?: string
          claim: string
          created_at?: string
          id?: string
          kind: string
          observed_at?: string
          organization_id: string
          product_id: string
          review_note?: string | null
          review_status?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          source_url: string
          value?: number | null
        }
        Update: {
          captured_by?: string
          claim?: string
          created_at?: string
          id?: string
          kind?: string
          observed_at?: string
          organization_id?: string
          product_id?: string
          review_note?: string | null
          review_status?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          source_url?: string
          value?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "product_evidence_product_id_organization_id_fkey"
            columns: ["product_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id", "organization_id"]
          },
        ]
      }
      products: {
        Row: {
          affiliate_url: string | null
          category: string | null
          commission_percent: number | null
          compare_at_price_cents: number | null
          created_at: string
          created_by: string
          currency: string
          description: string | null
          digital_asset_path: string | null
          digital_benefits: Json | null
          digital_delivery_type: string | null
          digital_external_url: string | null
          digital_instructions: string | null
          evidence: Json
          external_id: string | null
          fulfillment_mode: string | null
          height_cm: number | null
          id: string
          image_urls: Json | null
          is_bestseller: boolean | null
          is_featured: boolean | null
          is_new_arrival: boolean | null
          is_published_in_store: boolean | null
          length_cm: number | null
          name: string
          organization_id: string
          price_cents: number | null
          revenue_domain: Database["public"]["Enums"]["smkon_revenue_domain"]
          score: number | null
          score_rank: number
          score_reasons: Json
          short_description: string | null
          sku: string | null
          slug: string | null
          source: string
          status: string
          stock_quantity: number | null
          subcategory: string | null
          track_inventory: boolean | null
          type: string
          updated_at: string
          variant_option_names: string[]
          weight_grams: number | null
          width_cm: number | null
        }
        Insert: {
          affiliate_url?: string | null
          category?: string | null
          commission_percent?: number | null
          compare_at_price_cents?: number | null
          created_at?: string
          created_by?: string
          currency?: string
          description?: string | null
          digital_asset_path?: string | null
          digital_benefits?: Json | null
          digital_delivery_type?: string | null
          digital_external_url?: string | null
          digital_instructions?: string | null
          evidence?: Json
          external_id?: string | null
          fulfillment_mode?: string | null
          height_cm?: number | null
          id?: string
          image_urls?: Json | null
          is_bestseller?: boolean | null
          is_featured?: boolean | null
          is_new_arrival?: boolean | null
          is_published_in_store?: boolean | null
          length_cm?: number | null
          name: string
          organization_id: string
          price_cents?: number | null
          revenue_domain?: Database["public"]["Enums"]["smkon_revenue_domain"]
          score?: number | null
          score_rank?: never
          score_reasons?: Json
          short_description?: string | null
          sku?: string | null
          slug?: string | null
          source: string
          status?: string
          stock_quantity?: number | null
          subcategory?: string | null
          track_inventory?: boolean | null
          type?: string
          updated_at?: string
          variant_option_names?: string[]
          weight_grams?: number | null
          width_cm?: number | null
        }
        Update: {
          affiliate_url?: string | null
          category?: string | null
          commission_percent?: number | null
          compare_at_price_cents?: number | null
          created_at?: string
          created_by?: string
          currency?: string
          description?: string | null
          digital_asset_path?: string | null
          digital_benefits?: Json | null
          digital_delivery_type?: string | null
          digital_external_url?: string | null
          digital_instructions?: string | null
          evidence?: Json
          external_id?: string | null
          fulfillment_mode?: string | null
          height_cm?: number | null
          id?: string
          image_urls?: Json | null
          is_bestseller?: boolean | null
          is_featured?: boolean | null
          is_new_arrival?: boolean | null
          is_published_in_store?: boolean | null
          length_cm?: number | null
          name?: string
          organization_id?: string
          price_cents?: number | null
          revenue_domain?: Database["public"]["Enums"]["smkon_revenue_domain"]
          score?: number | null
          score_rank?: never
          score_reasons?: Json
          short_description?: string | null
          sku?: string | null
          slug?: string | null
          source?: string
          status?: string
          stock_quantity?: number | null
          subcategory?: string | null
          track_inventory?: boolean | null
          type?: string
          updated_at?: string
          variant_option_names?: string[]
          weight_grams?: number | null
          width_cm?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "products_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      product_reviews: {
        Row: {
          author_display_name: string
          body: string
          created_at: string
          id: string
          moderated_at: string | null
          moderated_by: string | null
          moderation_note: string | null
          order_item_id: string
          organization_id: string
          product_id: string
          rating: number
          status: string
          title: string | null
          updated_at: string
        }
        Insert: {
          author_display_name: string
          body: string
          created_at?: string
          id?: string
          moderated_at?: string | null
          moderated_by?: string | null
          moderation_note?: string | null
          order_item_id: string
          organization_id: string
          product_id: string
          rating: number
          status?: string
          title?: string | null
          updated_at?: string
        }
        Update: {
          author_display_name?: string
          body?: string
          created_at?: string
          id?: string
          moderated_at?: string | null
          moderated_by?: string | null
          moderation_note?: string | null
          order_item_id?: string
          organization_id?: string
          product_id?: string
          rating?: number
          status?: string
          title?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "product_reviews_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_reviews_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_reviews_order_item_id_fkey"
            columns: ["order_item_id"]
            isOneToOne: true
            referencedRelation: "store_order_items"
            referencedColumns: ["id"]
          },
        ]
      }
      product_variants: {
        Row: {
          compare_at_price_cents: number | null
          created_at: string
          id: string
          image_url: string | null
          is_active: boolean
          option_values: string[]
          organization_id: string
          position: number
          price_cents: number | null
          product_id: string
          sku: string | null
          stock_quantity: number
          updated_at: string
        }
        Insert: {
          compare_at_price_cents?: number | null
          created_at?: string
          id?: string
          image_url?: string | null
          is_active?: boolean
          option_values: string[]
          organization_id: string
          position?: number
          price_cents?: number | null
          product_id: string
          sku?: string | null
          stock_quantity?: number
          updated_at?: string
        }
        Update: {
          compare_at_price_cents?: number | null
          created_at?: string
          id?: string
          image_url?: string | null
          is_active?: boolean
          option_values?: string[]
          organization_id?: string
          position?: number
          price_cents?: number | null
          product_id?: string
          sku?: string | null
          stock_quantity?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "product_variants_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_variants_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      publication_job_events: {
        Row: {
          actor_id: string | null
          detail: Json
          event: string
          id: number
          job_id: string
          occurred_at: string
          organization_id: string
        }
        Insert: {
          actor_id?: string | null
          detail?: Json
          event: string
          id?: number
          job_id: string
          occurred_at?: string
          organization_id: string
        }
        Update: {
          actor_id?: string | null
          detail?: Json
          event?: string
          id?: number
          job_id?: string
          occurred_at?: string
          organization_id?: string
        }
        Relationships: []
      }
      publication_jobs: {
        Row: {
          cancel_reason: string | null
          cancelled_at: string | null
          cancelled_by: string | null
          channel: string
          checks: Json
          content_hash: string
          content_item_id: string
          content_version: number
          created_at: string
          created_by: string
          id: string
          last_run_at: string | null
          mode: string
          organization_id: string
          scheduled_for: string
          status: string
        }
        Insert: {
          cancel_reason?: string | null
          cancelled_at?: string | null
          cancelled_by?: string | null
          channel: string
          checks?: Json
          content_hash: string
          content_item_id: string
          content_version: number
          created_at?: string
          created_by: string
          id?: string
          last_run_at?: string | null
          mode?: string
          organization_id: string
          scheduled_for: string
          status?: string
        }
        Update: {
          cancel_reason?: string | null
          cancelled_at?: string | null
          cancelled_by?: string | null
          channel?: string
          checks?: Json
          content_hash?: string
          content_item_id?: string
          content_version?: number
          created_at?: string
          created_by?: string
          id?: string
          last_run_at?: string | null
          mode?: string
          organization_id?: string
          scheduled_for?: string
          status?: string
        }
        Relationships: []
      }
      sales_order_adjustments: {
        Row: {
          adjustment_type: string
          amount: number
          created_at: string
          currency: string
          external_adjustment_id: string | null
          id: string
          occurred_at: string
          organization_id: string
          sales_order_id: string
        }
        Insert: {
          adjustment_type: string
          amount: number
          created_at?: string
          currency: string
          external_adjustment_id?: string | null
          id?: string
          occurred_at: string
          organization_id: string
          sales_order_id: string
        }
        Update: {
          adjustment_type?: string
          amount?: number
          created_at?: string
          currency?: string
          external_adjustment_id?: string | null
          id?: string
          occurred_at?: string
          organization_id?: string
          sales_order_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "sales_order_adjustments_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sales_order_adjustments_sales_order_id_organization_id_fkey"
            columns: ["sales_order_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "sales_orders"
            referencedColumns: ["id", "organization_id"]
          },
        ]
      }
      sales_orders: {
        Row: {
          connection_id: string
          created_at: string
          currency: string
          discount_amount: number
          domain: Database["public"]["Enums"]["smkon_revenue_domain"]
          external_event_id: string | null
          external_order_id: string
          fee_amount: number
          gross_amount: number
          id: string
          occurred_at: string
          order_status: string
          organization_id: string
          provider: string
          refund_amount: number
          settled_at: string | null
          shipping_amount: number
        }
        Insert: {
          connection_id: string
          created_at?: string
          currency: string
          discount_amount?: number
          domain?: Database["public"]["Enums"]["smkon_revenue_domain"]
          external_event_id?: string | null
          external_order_id: string
          fee_amount?: number
          gross_amount: number
          id?: string
          occurred_at: string
          order_status: string
          organization_id: string
          provider: string
          refund_amount?: number
          settled_at?: string | null
          shipping_amount?: number
        }
        Update: {
          connection_id?: string
          created_at?: string
          currency?: string
          discount_amount?: number
          domain?: Database["public"]["Enums"]["smkon_revenue_domain"]
          external_event_id?: string | null
          external_order_id?: string
          fee_amount?: number
          gross_amount?: number
          id?: string
          occurred_at?: string
          order_status?: string
          organization_id?: string
          provider?: string
          refund_amount?: number
          settled_at?: string | null
          shipping_amount?: number
        }
        Relationships: [
          {
            foreignKeyName: "sales_orders_connection_id_organization_id_domain_fkey"
            columns: ["connection_id", "organization_id", "domain"]
            isOneToOne: false
            referencedRelation: "source_connections"
            referencedColumns: ["id", "organization_id", "domain"]
          },
          {
            foreignKeyName: "sales_orders_external_event_id_fkey"
            columns: ["external_event_id"]
            isOneToOne: false
            referencedRelation: "external_events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sales_orders_external_event_id_organization_id_domain_fkey"
            columns: ["external_event_id", "organization_id", "domain"]
            isOneToOne: false
            referencedRelation: "external_events"
            referencedColumns: ["id", "organization_id", "domain"]
          },
          {
            foreignKeyName: "sales_orders_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      social_accounts: {
        Row: {
          account_type: string
          capabilities: string[]
          created_at: string
          display_name: string | null
          external_account_id: string
          handle: string | null
          id: string
          last_error_code: string | null
          last_synced_at: string | null
          network: string
          organization_id: string
          status: Database["public"]["Enums"]["smkon_connection_status"]
          updated_at: string
          via: string
        }
        Insert: {
          account_type: string
          capabilities?: string[]
          created_at?: string
          display_name?: string | null
          external_account_id: string
          handle?: string | null
          id?: string
          last_error_code?: string | null
          last_synced_at?: string | null
          network: string
          organization_id: string
          status?: Database["public"]["Enums"]["smkon_connection_status"]
          updated_at?: string
          via: string
        }
        Update: {
          account_type?: string
          capabilities?: string[]
          created_at?: string
          display_name?: string | null
          external_account_id?: string
          handle?: string | null
          id?: string
          last_error_code?: string | null
          last_synced_at?: string | null
          network?: string
          organization_id?: string
          status?: Database["public"]["Enums"]["smkon_connection_status"]
          updated_at?: string
          via?: string
        }
        Relationships: [
          {
            foreignKeyName: "social_accounts_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      source_connections: {
        Row: {
          created_at: string
          display_name: string | null
          domain: Database["public"]["Enums"]["smkon_revenue_domain"]
          external_account_id: string | null
          granted_scopes: string[]
          id: string
          last_error_code: string | null
          last_synced_at: string | null
          organization_id: string
          provider: string
          status: Database["public"]["Enums"]["smkon_connection_status"]
          updated_at: string
        }
        Insert: {
          created_at?: string
          display_name?: string | null
          domain: Database["public"]["Enums"]["smkon_revenue_domain"]
          external_account_id?: string | null
          granted_scopes?: string[]
          id?: string
          last_error_code?: string | null
          last_synced_at?: string | null
          organization_id: string
          provider: string
          status?: Database["public"]["Enums"]["smkon_connection_status"]
          updated_at?: string
        }
        Update: {
          created_at?: string
          display_name?: string | null
          domain?: Database["public"]["Enums"]["smkon_revenue_domain"]
          external_account_id?: string | null
          granted_scopes?: string[]
          id?: string
          last_error_code?: string | null
          last_synced_at?: string | null
          organization_id?: string
          provider?: string
          status?: Database["public"]["Enums"]["smkon_connection_status"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "source_connections_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      user_active_workspace: {
        Row: {
          organization_id: string
          updated_at: string
          user_id: string
        }
        Insert: {
          organization_id: string
          updated_at?: string
          user_id: string
        }
        Update: {
          organization_id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_active_workspace_organization_id_user_id_fkey"
            columns: ["organization_id", "user_id"]
            isOneToOne: false
            referencedRelation: "organization_members"
            referencedColumns: ["organization_id", "user_id"]
          },
        ]
      }
      store_settings: {
        Row: {
          accent_color: string
          announcement_bar: Json
          categories_nav: Json
          created_at: string
          featured_categories: Json
          free_shipping_min_cents: number | null
          hero_banners: Json
          id: string
          is_store_active: boolean
          legal_address: string | null
          legal_business_name: string | null
          legal_document: string | null
          logo_url: string | null
          max_interest_free_installments: number | null
          min_installment_cents: number
          organization_id: string
          primary_color: string
          shipping_origin_cep: string
          social_links: Json
          store_name: string
          store_tagline: string | null
          support_email: string | null
          support_hours_label: string | null
          support_whatsapp: string | null
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          accent_color?: string
          announcement_bar?: Json
          categories_nav?: Json
          created_at?: string
          featured_categories?: Json
          free_shipping_min_cents?: number | null
          hero_banners?: Json
          id?: string
          is_store_active?: boolean
          legal_address?: string | null
          legal_business_name?: string | null
          legal_document?: string | null
          logo_url?: string | null
          max_interest_free_installments?: number | null
          min_installment_cents?: number
          organization_id: string
          primary_color?: string
          shipping_origin_cep?: string
          social_links?: Json
          store_name?: string
          store_tagline?: string | null
          support_email?: string | null
          support_hours_label?: string | null
          support_whatsapp?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          accent_color?: string
          announcement_bar?: Json
          categories_nav?: Json
          created_at?: string
          featured_categories?: Json
          free_shipping_min_cents?: number | null
          hero_banners?: Json
          id?: string
          is_store_active?: boolean
          legal_address?: string | null
          legal_business_name?: string | null
          legal_document?: string | null
          logo_url?: string | null
          max_interest_free_installments?: number | null
          min_installment_cents?: number
          organization_id?: string
          primary_color?: string
          shipping_origin_cep?: string
          social_links?: Json
          store_name?: string
          store_tagline?: string | null
          support_email?: string | null
          support_hours_label?: string | null
          support_whatsapp?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "store_settings_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: true
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      store_integration_secrets: {
        Row: {
          created_at: string
          encrypted_config: Json
          id: string
          organization_id: string
          provider: string
          sandbox: boolean
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          created_at?: string
          encrypted_config: Json
          id?: string
          organization_id: string
          provider: string
          sandbox?: boolean
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          created_at?: string
          encrypted_config?: Json
          id?: string
          organization_id?: string
          provider?: string
          sandbox?: boolean
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "store_integration_secrets_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      store_coupons: {
        Row: {
          active: boolean
          code: string
          created_at: string
          created_by: string | null
          description: string | null
          discount_type: string
          discount_value: number
          expires_at: string | null
          id: string
          max_uses: number | null
          min_order_cents: number
          organization_id: string
          updated_at: string
          used_count: number
        }
        Insert: {
          active?: boolean
          code: string
          created_at?: string
          created_by?: string | null
          description?: string | null
          discount_type: string
          discount_value: number
          expires_at?: string | null
          id?: string
          max_uses?: number | null
          min_order_cents?: number
          organization_id: string
          updated_at?: string
          used_count?: number
        }
        Update: {
          active?: boolean
          code?: string
          created_at?: string
          created_by?: string | null
          description?: string | null
          discount_type?: string
          discount_value?: number
          expires_at?: string | null
          id?: string
          max_uses?: number | null
          min_order_cents?: number
          organization_id?: string
          updated_at?: string
          used_count?: number
        }
        Relationships: [
          {
            foreignKeyName: "store_coupons_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      store_orders: {
        Row: {
          access_token_hash: string
          boleto_url: string | null
          coupon_code: string | null
          created_at: string
          currency: string
          customer_email: string
          customer_name: string
          customer_phone: string
          discount_cents: number
          external_payment_id: string | null
          has_digital_items: boolean
          has_physical_items: boolean
          id: string
          notes: string | null
          order_code: string
          organization_id: string
          payment_checkout_url: string | null
          payment_method: string | null
          payment_provider: string
          payment_status: string
          pix_qr_code: string | null
          pix_qr_code_base64: string | null
          sales_order_id: string | null
          shipping_address: Json | null
          shipping_carrier: string | null
          shipping_cents: number
          shipping_delivery_days: number | null
          shipping_provider: string | null
          shipping_service_id: string | null
          shipping_service_name: string | null
          shipping_status: string
          status: string
          subtotal_cents: number
          total_cents: number
          tracking_code: string | null
          tracking_url: string | null
          updated_at: string
        }
        Insert: {
          access_token_hash: string
          boleto_url?: string | null
          coupon_code?: string | null
          created_at?: string
          currency?: string
          customer_email: string
          customer_name: string
          customer_phone: string
          discount_cents?: number
          external_payment_id?: string | null
          has_digital_items?: boolean
          has_physical_items?: boolean
          id?: string
          notes?: string | null
          order_code: string
          organization_id: string
          payment_checkout_url?: string | null
          payment_method?: string | null
          payment_provider?: string
          payment_status?: string
          pix_qr_code?: string | null
          pix_qr_code_base64?: string | null
          sales_order_id?: string | null
          shipping_address?: Json | null
          shipping_carrier?: string | null
          shipping_cents?: number
          shipping_delivery_days?: number | null
          shipping_provider?: string | null
          shipping_service_id?: string | null
          shipping_service_name?: string | null
          shipping_status?: string
          status?: string
          subtotal_cents: number
          total_cents: number
          tracking_code?: string | null
          tracking_url?: string | null
          updated_at?: string
        }
        Update: {
          access_token_hash?: string
          boleto_url?: string | null
          coupon_code?: string | null
          created_at?: string
          currency?: string
          customer_email?: string
          customer_name?: string
          customer_phone?: string
          discount_cents?: number
          external_payment_id?: string | null
          has_digital_items?: boolean
          has_physical_items?: boolean
          id?: string
          notes?: string | null
          order_code?: string
          organization_id?: string
          payment_checkout_url?: string | null
          payment_method?: string | null
          payment_provider?: string
          payment_status?: string
          pix_qr_code?: string | null
          pix_qr_code_base64?: string | null
          sales_order_id?: string | null
          shipping_address?: Json | null
          shipping_carrier?: string | null
          shipping_cents?: number
          shipping_delivery_days?: number | null
          shipping_provider?: string | null
          shipping_service_id?: string | null
          shipping_service_name?: string | null
          shipping_status?: string
          status?: string
          subtotal_cents?: number
          total_cents?: number
          tracking_code?: string | null
          tracking_url?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "store_orders_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "store_orders_sales_order_id_fkey"
            columns: ["sales_order_id"]
            isOneToOne: false
            referencedRelation: "sales_orders"
            referencedColumns: ["id"]
          },
        ]
      }
      store_order_items: {
        Row: {
          created_at: string
          fulfillment_mode: string
          id: string
          order_id: string
          organization_id: string
          product_id: string
          product_name: string
          quantity: number
          sku: string | null
          total_cents: number
          unit_price_cents: number
          variant_id: string | null
          variant_label: string | null
        }
        Insert: {
          created_at?: string
          fulfillment_mode: string
          id?: string
          order_id: string
          organization_id: string
          product_id: string
          product_name: string
          quantity: number
          sku?: string | null
          total_cents: number
          unit_price_cents: number
          variant_id?: string | null
          variant_label?: string | null
        }
        Update: {
          created_at?: string
          fulfillment_mode?: string
          id?: string
          order_id?: string
          organization_id?: string
          product_id?: string
          product_name?: string
          quantity?: number
          sku?: string | null
          total_cents?: number
          unit_price_cents?: number
          variant_id?: string | null
          variant_label?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "store_order_items_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "store_orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "store_order_items_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "store_order_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "store_order_items_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      store_shipment_events: {
        Row: {
          created_at: string
          created_by: string | null
          description: string
          id: string
          location: string | null
          occurred_at: string
          order_id: string
          organization_id: string
          status: string
          tracking_code: string | null
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          description: string
          id?: string
          location?: string | null
          occurred_at?: string
          order_id: string
          organization_id: string
          status: string
          tracking_code?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          description?: string
          id?: string
          location?: string | null
          occurred_at?: string
          order_id?: string
          organization_id?: string
          status?: string
          tracking_code?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "store_shipment_events_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "store_orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "store_shipment_events_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      store_digital_deliveries: {
        Row: {
          created_at: string
          delivery_token_hash: string
          delivery_token_hint: string | null
          download_count: number
          expires_at: string | null
          id: string
          last_accessed_at: string | null
          max_downloads: number
          order_id: string
          order_item_id: string
          organization_id: string
          product_id: string
          revoked_at: string | null
        }
        Insert: {
          created_at?: string
          delivery_token_hash: string
          delivery_token_hint?: string | null
          download_count?: number
          expires_at?: string | null
          id?: string
          last_accessed_at?: string | null
          max_downloads?: number
          order_id: string
          order_item_id: string
          organization_id: string
          product_id: string
          revoked_at?: string | null
        }
        Update: {
          created_at?: string
          delivery_token_hash?: string
          delivery_token_hint?: string | null
          download_count?: number
          expires_at?: string | null
          id?: string
          last_accessed_at?: string | null
          max_downloads?: number
          order_id?: string
          order_item_id?: string
          organization_id?: string
          product_id?: string
          revoked_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "store_digital_deliveries_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "store_orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "store_digital_deliveries_order_item_id_fkey"
            columns: ["order_item_id"]
            isOneToOne: true
            referencedRelation: "store_order_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "store_digital_deliveries_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "store_digital_deliveries_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      store_payments: {
        Row: {
          amount_cents: number
          created_at: string
          currency: string
          external_payment_id: string
          fee_cents: number
          id: string
          idempotency_key: string | null
          occurred_at: string
          order_id: string
          organization_id: string
          payload_hash: string
          payment_method: string | null
          provider: string
          status: string
        }
        Insert: {
          amount_cents: number
          created_at?: string
          currency?: string
          external_payment_id: string
          fee_cents?: number
          id?: string
          idempotency_key?: string | null
          occurred_at?: string
          order_id: string
          organization_id: string
          payload_hash: string
          payment_method?: string | null
          provider: string
          status: string
        }
        Update: {
          amount_cents?: number
          created_at?: string
          currency?: string
          external_payment_id?: string
          fee_cents?: number
          id?: string
          idempotency_key?: string | null
          occurred_at?: string
          order_id?: string
          organization_id?: string
          payload_hash?: string
          payment_method?: string | null
          provider?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "store_payments_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "store_orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "store_payments_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      studio_projects: {
        Row: {
          archived_at: string | null
          archived_by: string | null
          created_at: string
          created_by: string
          document: Json
          guides: Json
          height: number | null
          id: string
          name: string
          organization_id: string
          save_window_count: number
          save_window_start: string
          updated_at: string
          updated_by: string
          version: number
          version_window_count: number
          version_window_start: string
          width: number | null
        }
        Insert: never
        Update: never
        Relationships: [
          {
            foreignKeyName: "studio_projects_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      studio_project_versions: {
        Row: {
          bytes: number
          created_at: string
          created_by: string
          document: Json
          id: string
          kind: string
          label: string
          organization_id: string
          project_id: string
        }
        Insert: never
        Update: never
        Relationships: []
      }
      support_agents: {
        Row: {
          availability_status: string
          created_at: string
          department_slugs: string[]
          display_name: string
          id: string
          is_active: boolean
          last_seen_at: string | null
          max_concurrent_tickets: number
          organization_id: string
          specialties: string[]
          support_role: string
          updated_at: string
          user_id: string
        }
        Insert: {
          availability_status?: string
          created_at?: string
          department_slugs?: string[]
          display_name: string
          id?: string
          is_active?: boolean
          last_seen_at?: string | null
          max_concurrent_tickets?: number
          organization_id: string
          specialties?: string[]
          support_role?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          availability_status?: string
          created_at?: string
          department_slugs?: string[]
          display_name?: string
          id?: string
          is_active?: boolean
          last_seen_at?: string | null
          max_concurrent_tickets?: number
          organization_id?: string
          specialties?: string[]
          support_role?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      support_attachments: {
        Row: {
          created_at: string
          file_name: string
          id: string
          message_id: string | null
          mime_type: string
          organization_id: string
          size_bytes: number
          storage_path: string
          ticket_id: string
          uploaded_by_type: string
        }
        Insert: {
          created_at?: string
          file_name: string
          id?: string
          message_id?: string | null
          mime_type: string
          organization_id: string
          size_bytes: number
          storage_path: string
          ticket_id: string
          uploaded_by_type: string
        }
        Update: {
          created_at?: string
          file_name?: string
          id?: string
          message_id?: string | null
          mime_type?: string
          organization_id?: string
          size_bytes?: number
          storage_path?: string
          ticket_id?: string
          uploaded_by_type?: string
        }
        Relationships: []
      }
      support_canned_responses: {
        Row: {
          body: string
          category_slug: string | null
          created_at: string
          created_by: string | null
          id: string
          organization_id: string
          shortcut: string | null
          title: string
          updated_at: string
        }
        Insert: {
          body: string
          category_slug?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          organization_id: string
          shortcut?: string | null
          title: string
          updated_at?: string
        }
        Update: {
          body?: string
          category_slug?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          organization_id?: string
          shortcut?: string | null
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      support_categories: {
        Row: {
          captures_diagnostics: boolean
          created_at: string
          default_priority: string
          department_id: string | null
          id: string
          is_active: boolean
          name: string
          organization_id: string
          position: number
          requires_order_code: boolean
          slug: string
        }
        Insert: {
          captures_diagnostics?: boolean
          created_at?: string
          default_priority?: string
          department_id?: string | null
          id?: string
          is_active?: boolean
          name: string
          organization_id: string
          position?: number
          requires_order_code?: boolean
          slug: string
        }
        Update: {
          captures_diagnostics?: boolean
          created_at?: string
          default_priority?: string
          department_id?: string | null
          id?: string
          is_active?: boolean
          name?: string
          organization_id?: string
          position?: number
          requires_order_code?: boolean
          slug?: string
        }
        Relationships: []
      }
      support_csat_ratings: {
        Row: {
          comment: string | null
          created_at: string
          id: string
          organization_id: string
          rating: number
          ticket_id: string
        }
        Insert: {
          comment?: string | null
          created_at?: string
          id?: string
          organization_id: string
          rating: number
          ticket_id: string
        }
        Update: {
          comment?: string | null
          created_at?: string
          id?: string
          organization_id?: string
          rating?: number
          ticket_id?: string
        }
        Relationships: []
      }
      support_departments: {
        Row: {
          created_at: string
          description: string | null
          id: string
          is_active: boolean
          name: string
          organization_id: string
          slug: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          description?: string | null
          id?: string
          is_active?: boolean
          name: string
          organization_id: string
          slug: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          description?: string | null
          id?: string
          is_active?: boolean
          name?: string
          organization_id?: string
          slug?: string
          updated_at?: string
        }
        Relationships: []
      }
      support_incidents: {
        Row: {
          affected_category_slug: string | null
          created_at: string
          created_by: string | null
          description: string
          id: string
          organization_id: string
          public_notice: string | null
          resolved_at: string | null
          severity: string
          show_public_banner: boolean
          status: string
          title: string
          updated_at: string
        }
        Insert: {
          affected_category_slug?: string | null
          created_at?: string
          created_by?: string | null
          description: string
          id?: string
          organization_id: string
          public_notice?: string | null
          resolved_at?: string | null
          severity?: string
          show_public_banner?: boolean
          status?: string
          title: string
          updated_at?: string
        }
        Update: {
          affected_category_slug?: string | null
          created_at?: string
          created_by?: string | null
          description?: string
          id?: string
          organization_id?: string
          public_notice?: string | null
          resolved_at?: string | null
          severity?: string
          show_public_banner?: boolean
          status?: string
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      support_kb_articles: {
        Row: {
          body: string
          category_slug: string
          created_at: string
          helpful_no: number
          helpful_yes: number
          id: string
          is_published: boolean
          organization_id: string
          slug: string
          title: string
          updated_at: string
          updated_by: string | null
          visibility: string
        }
        Insert: {
          body: string
          category_slug?: string
          created_at?: string
          helpful_no?: number
          helpful_yes?: number
          id?: string
          is_published?: boolean
          organization_id: string
          slug: string
          title: string
          updated_at?: string
          updated_by?: string | null
          visibility?: string
        }
        Update: {
          body?: string
          category_slug?: string
          created_at?: string
          helpful_no?: number
          helpful_yes?: number
          id?: string
          is_published?: boolean
          organization_id?: string
          slug?: string
          title?: string
          updated_at?: string
          updated_by?: string | null
          visibility?: string
        }
        Relationships: []
      }
      support_messages: {
        Row: {
          body: string
          channel: string
          created_at: string
          id: string
          is_internal_note: boolean
          organization_id: string
          sender_name: string
          sender_type: string
          sender_user_id: string | null
          ticket_id: string
        }
        Insert: {
          body: string
          channel?: string
          created_at?: string
          id?: string
          is_internal_note?: boolean
          organization_id: string
          sender_name: string
          sender_type: string
          sender_user_id?: string | null
          ticket_id: string
        }
        Update: {
          body?: string
          channel?: string
          created_at?: string
          id?: string
          is_internal_note?: boolean
          organization_id?: string
          sender_name?: string
          sender_type?: string
          sender_user_id?: string | null
          ticket_id?: string
        }
        Relationships: []
      }
      support_qa_reviews: {
        Row: {
          checklist: Json
          created_at: string
          id: string
          notes: string | null
          organization_id: string
          reviewer_id: string
          score: number
          ticket_id: string
        }
        Insert: {
          checklist?: Json
          created_at?: string
          id?: string
          notes?: string | null
          organization_id: string
          reviewer_id: string
          score: number
          ticket_id: string
        }
        Update: {
          checklist?: Json
          created_at?: string
          id?: string
          notes?: string | null
          organization_id?: string
          reviewer_id?: string
          score?: number
          ticket_id?: string
        }
        Relationships: []
      }
      support_sla_config: {
        Row: {
          allow_customer_reopen_days: number
          auto_assign_enabled: boolean
          business_days: number[]
          created_at: string
          end_hour: number
          first_response_business_hours: number
          holidays: Json
          organization_id: string
          resolution_business_hours: number
          start_hour: number
          timezone: string
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          allow_customer_reopen_days?: number
          auto_assign_enabled?: boolean
          business_days?: number[]
          created_at?: string
          end_hour?: number
          first_response_business_hours?: number
          holidays?: Json
          organization_id: string
          resolution_business_hours?: number
          start_hour?: number
          timezone?: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          allow_customer_reopen_days?: number
          auto_assign_enabled?: boolean
          business_days?: number[]
          created_at?: string
          end_hour?: number
          first_response_business_hours?: number
          holidays?: Json
          organization_id?: string
          resolution_business_hours?: number
          start_hour?: number
          timezone?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      support_ticket_events: {
        Row: {
          actor_name: string
          actor_type: string
          actor_user_id: string | null
          created_at: string
          detail: Json
          event_type: string
          id: number
          organization_id: string
          ticket_id: string
        }
        Insert: {
          actor_name: string
          actor_type: string
          actor_user_id?: string | null
          created_at?: string
          detail?: Json
          event_type: string
          id?: never
          organization_id: string
          ticket_id: string
        }
        Update: never
        Relationships: []
      }
      support_ticket_presence: {
        Row: {
          agent_name: string
          last_ping_at: string
          mode: string
          organization_id: string
          ticket_id: string
          user_id: string
        }
        Insert: {
          agent_name: string
          last_ping_at?: string
          mode?: string
          organization_id: string
          ticket_id: string
          user_id: string
        }
        Update: {
          agent_name?: string
          last_ping_at?: string
          mode?: string
          organization_id?: string
          ticket_id?: string
          user_id?: string
        }
        Relationships: []
      }
      support_tickets: {
        Row: {
          access_token_hash: string
          assigned_agent_id: string | null
          category_slug: string
          channel: string
          closed_at: string | null
          created_at: string
          customer_email: string
          customer_name: string
          customer_phone: string | null
          customer_user_id: string | null
          department_id: string | null
          description: string
          diagnostic_payload: Json | null
          first_human_response_at: string | null
          id: string
          incident_id: string | null
          order_code: string | null
          order_id: string | null
          organization_id: string
          priority: string
          protocol: string
          related_ticket_id: string | null
          reopened_count: number
          resolved_at: string | null
          sla_first_response_due_at: string
          sla_paused_at: string | null
          sla_paused_seconds: number
          sla_resolution_due_at: string
          status: string
          subject: string
          updated_at: string
          version: number
        }
        Insert: {
          access_token_hash: string
          assigned_agent_id?: string | null
          category_slug?: string
          channel?: string
          closed_at?: string | null
          created_at?: string
          customer_email: string
          customer_name: string
          customer_phone?: string | null
          customer_user_id?: string | null
          department_id?: string | null
          description: string
          diagnostic_payload?: Json | null
          first_human_response_at?: string | null
          id?: string
          incident_id?: string | null
          order_code?: string | null
          order_id?: string | null
          organization_id: string
          priority?: string
          protocol: string
          related_ticket_id?: string | null
          reopened_count?: number
          resolved_at?: string | null
          sla_first_response_due_at: string
          sla_paused_at?: string | null
          sla_paused_seconds?: number
          sla_resolution_due_at: string
          status?: string
          subject: string
          updated_at?: string
          version?: number
        }
        Update: {
          access_token_hash?: string
          assigned_agent_id?: string | null
          category_slug?: string
          channel?: string
          closed_at?: string | null
          created_at?: string
          customer_email?: string
          customer_name?: string
          customer_phone?: string | null
          customer_user_id?: string | null
          department_id?: string | null
          description?: string
          diagnostic_payload?: Json | null
          first_human_response_at?: string | null
          id?: string
          incident_id?: string | null
          order_code?: string | null
          order_id?: string | null
          organization_id?: string
          priority?: string
          protocol?: string
          related_ticket_id?: string | null
          reopened_count?: number
          resolved_at?: string | null
          sla_first_response_due_at?: string
          sla_paused_at?: string | null
          sla_paused_seconds?: number
          sla_resolution_due_at?: string
          status?: string
          subject?: string
          updated_at?: string
          version?: number
        }
        Relationships: []
      }
    }
    Views: {
      affiliate_commission_summary: {
        Row: {
          approved_amount: number | null
          cancelled_amount: number | null
          conversions: number | null
          currency: string | null
          forecast_amount: number | null
          organization_id: string | null
          paid_amount: number | null
          reversed_amount: number | null
          settled_amount: number | null
        }
        Relationships: []
      }
      contact_consent_state: {
        Row: {
          channel: string | null
          contact_id: string | null
          event_id: string | null
          granted: boolean | null
          occurred_at: string | null
          organization_id: string | null
          purpose: string | null
        }
        Relationships: []
      }
    }
    Functions: {
      agent_archive_mission: {
        Args: { p_mission_id: string }
        Returns: undefined
      }
      agent_cancel_run: {
        Args: { p_reason: string; p_run_id: string }
        Returns: undefined
      }
      agent_claim_next_run: {
        Args: never
        Returns: {
          agent: string
          claimed_at: string
          created_by: string
          goal: string
          granted_tools: string[]
          max_steps: number
          organization_id: string
          run_id: string
          step_count: number
        }[]
      }
      agent_create_mission: {
        Args: {
          p_agent: string
          p_goal: string
          p_interval_hours?: number
          p_max_steps: number
          p_name: string
          p_organization_id: string
          p_run_hour?: number
          p_run_minute?: number
          p_run_weekday?: number
          p_schedule_kind: string
          p_timezone?: string
        }
        Returns: string
      }
      agent_draft_content: {
        Args: { p_draft: Json; p_run_id: string }
        Returns: {
          content_hash: string
          content_id: string
          content_status: string
          content_version: number
        }[]
      }
      agent_enqueue_due_missions: {
        Args: { p_limit?: number }
        Returns: {
          mission_id: string
          run_id: string | null
          skip_reason: string | null
        }[]
      }
      agent_mission_next_run: {
        Args: {
          p_after: string
          p_hour: number
          p_interval_hours: number
          p_kind: string
          p_minute: number
          p_timezone: string
          p_weekday: number
        }
        Returns: string
      }
      agent_model_spend_since: {
        Args: { p_since: string }
        Returns: number
      }
      agent_reap_stale_runs: {
        Args: { p_lease_seconds?: number }
        Returns: number
      }
      agent_record_model_usage: {
        Args: {
          p_cost_usd: number
          p_input_tokens: number
          p_model: string
          p_output_tokens: number
          p_phase: string
          p_run_id: string
        }
        Returns: undefined
      }
      agent_set_kill_switch: {
        Args: { p_on: boolean; p_organization_id: string; p_reason?: string }
        Returns: number
      }
      agent_set_mission_enabled: {
        Args: { p_enabled: boolean; p_mission_id: string }
        Returns: string
      }
      agent_set_tool: {
        Args: { p_enabled: boolean; p_organization_id: string; p_tool: string }
        Returns: undefined
      }
      agent_start_run: {
        Args: { p_agent: string; p_goal: string; p_max_steps?: number; p_organization_id: string }
        Returns: string
      }
      agent_tool_catalog: {
        Args: never
        Returns: { description: string; kind: string; tool: string }[]
      }
      agent_update_limits: {
        Args: { p_max_runs_per_day: number; p_max_steps_per_run: number; p_organization_id: string }
        Returns: undefined
      }
      accept_invitation: {
        Args: { p_token_hash: string }
        Returns: {
          member_role: string
          workspace_id: string
        }[]
      }
      request_external_action: {
        Args: { p_action: string; p_payload: Json; p_social_account_id: string }
        Returns: { payload_hash: string; request_id: string }[]
      }
      decide_external_action: {
        Args: { p_decision: string; p_expected_hash: string; p_note?: string; p_request_id: string }
        Returns: string
      }
      cancel_external_action: {
        Args: { p_request_id: string }
        Returns: undefined
      }
      external_action_hash: {
        Args: { p_action: string; p_payload: Json }
        Returns: string
      }
      approve_content: {
        Args: { p_content_id: string; p_expected_hash: string; p_note?: string }
        Returns: {
          approved_hash: string
          approved_version: number
          content_id: string
        }[]
      }
      content_canonical_hash: {
        Args: { item: Database["public"]["Tables"]["content_items"]["Row"] }
        Returns: string
      }
      archive_creator_reference: {
        Args: { p_reference_id: string }
        Returns: undefined
      }
      archive_media_asset: {
        Args: { p_media_id: string }
        Returns: undefined
      }
      cancel_publication: {
        Args: { p_job_id: string; p_reason: string }
        Returns: undefined
      }
      create_invitation: {
        Args: {
          p_email: string
          p_organization_id: string
          p_role: string
          p_token_hash: string
        }
        Returns: {
          created: boolean
          invitation_expires_at: string
          invitation_id: string
        }[]
      }
      anonymize_contact: {
        Args: { p_contact_id: string; p_reason: string }
        Returns: string
      }
      create_contact: {
        Args: {
          p_consent_channel?: string
          p_consent_occurred_at?: string
          p_display_name: string | null
          p_email: string | null
          p_evidence_ref?: string
          p_evidence_type?: string
          p_legal_basis: string
          p_organization_id: string
          p_phone: string | null
          p_purpose: string
          p_source: string
          p_source_detail: string | null
        }
        Returns: string
      }
      export_contact_data: {
        Args: { p_contact_id: string }
        Returns: Json
      }
      record_consent: {
        Args: {
          p_action: string
          p_channel: string
          p_contact_id: string
          p_evidence_ref?: string
          p_evidence_type: string
          p_occurred_at?: string
          p_purpose: string
        }
        Returns: string
      }
      register_data_subject_request: {
        Args: { p_contact_id: string; p_details?: string; p_kind: string; p_received_at?: string; p_received_via: string }
        Returns: string
      }
      resolve_data_subject_request: {
        Args: { p_note?: string; p_request_id: string; p_status: string }
        Returns: undefined
      }
      revoke_all_consents: {
        Args: { p_contact_id: string; p_evidence_ref?: string; p_evidence_type: string }
        Returns: number
      }
      update_contact: {
        Args: {
          p_contact_id: string
          p_display_name: string | null
          p_email: string | null
          p_legal_basis: string
          p_phone: string | null
          p_purpose: string
        }
        Returns: undefined
      }
      studio_archive_project: {
        Args: { p_id: string }
        Returns: undefined
      }
      studio_save_project: {
        Args: {
          p_base_version: number
          p_document: Json
          p_guides: Json
          p_id: string
          p_name: string
          p_organization_id: string
        }
        Returns: {
          updated_at: string
          version: number
        }[]
      }
      studio_save_version: {
        Args: {
          p_document: Json
          p_id: string
          p_kind: string
          p_label: string
          p_project_id: string
        }
        Returns: undefined
      }
      store_admin_update_order: {
        Args: {
          p_order_id: string
          p_reason?: string | null
          p_to_status?: string | null
          p_tracking_code?: string | null
          p_tracking_url?: string | null
        }
        Returns: Json
      }
      store_admin_order_summary: {
        Args: { p_organization_id: string }
        Returns: {
          approved_orders: number
          approved_revenue_cents: number
          awaiting_dispatch_orders: number
          cancelled_orders: number
          pending_payment_orders: number
          refunded_orders: number
          total_orders: number
        }[]
      }
      store_confirm_payment: {
        Args: {
          p_amount_cents?: number | null
          p_delivery_tokens?: Json
          p_external_payment_id: string
          p_fee_cents?: number
          p_order_id: string
          p_payload_hash?: string | null
          p_payment_method?: string | null
          p_payment_status: string
          p_provider: string
        }
        Returns: Json
      }
      store_create_order: {
        Args: {
          p_access_token_hash: string
          p_coupon_code?: string | null
          p_customer_email: string
          p_customer_name: string
          p_customer_phone: string
          p_items: Json
          p_order_code: string
          p_organization_id: string
          p_payment_method?: string | null
          p_payment_provider?: string
          p_shipping_address?: Json | null
          p_shipping_carrier?: string | null
          p_shipping_cents?: number
          p_shipping_delivery_days?: number | null
          p_shipping_provider?: string | null
          p_shipping_service_id?: string | null
          p_shipping_service_name?: string | null
        }
        Returns: Json
      }
      store_submit_review: {
        Args: {
          p_access_token_hash: string
          p_author_display_name: string
          p_body: string
          p_order_code: string
          p_order_item_id: string
          p_rating: number
          p_title?: string | null
        }
        Returns: Json
      }
      support_bootstrap_workspace: {
        Args: { p_organization_id: string }
        Returns: undefined
      }
      ensure_workspace: {
        Args: never
        Returns: {
          member_role: string
          workspace_id: string
        }[]
      }
      rate_limit_consume: {
        Args: { p_scope: string; p_subject?: string }
        Returns: {
          allowed: boolean
          remaining: number
          retry_after_seconds: number
        }[]
      }
      ai_assist_record_usage: {
        Args: {
          p_cost_usd: number
          p_feature: string
          p_input_tokens: number
          p_model: string
          p_organization_id: string
          p_output_tokens: number
        }
        Returns: undefined
      }
      ai_assist_spend_since: {
        Args: { p_organization_id: string; p_since: string }
        Returns: number
      }
      rate_limit_consume_login: {
        Args: { p_scope: string; p_subject: string }
        Returns: {
          allowed: boolean
          remaining: number
          retry_after_seconds: number
        }[]
      }
      review_product_evidence: {
        Args: { p_decision: string; p_evidence_id: string; p_note?: string }
        Returns: {
          evidence_id: string
          product_score: number | null
        }[]
      }
      run_publication_dry_run: {
        Args: { p_job_id: string }
        Returns: {
          checks: Json
          job_status: string
        }[]
      }
      schedule_publication: {
        Args: { p_channel: string; p_content_id: string; p_scheduled_for: string }
        Returns: string
      }
      register_media_asset: {
        Args: { p_original_name: string; p_storage_path: string }
        Returns: string
      }
      revoke_media_license: {
        Args: { p_license_id: string; p_reason: string }
        Returns: undefined
      }
      revoke_invitation: {
        Args: { p_invitation_id: string }
        Returns: undefined
      }
      change_member_role: {
        Args: { p_organization_id: string; p_role: string; p_user_id: string }
        Returns: {
          changed: boolean
          member_role: string
          user_id: string
        }[]
      }
      list_workspace_members: {
        Args: { p_organization_id: string }
        Returns: {
          email: string | null
          joined_at: string
          member_role: string
          user_id: string
        }[]
      }
      remove_member: {
        Args: { p_organization_id: string; p_user_id: string }
        Returns: undefined
      }
      set_active_workspace: {
        Args: { p_organization_id: string }
        Returns: {
          member_role: string
          workspace_id: string
        }[]
      }
      workspace_overview: {
        Args: { p_organization_id: string }
        Returns: Json
      }
    }
    Enums: {
      smkon_commission_status:
        | "pending"
        | "approved"
        | "settled"
        | "cancelled"
        | "reversed"
        | "paid"
      smkon_connection_status:
        | "pending"
        | "connected"
        | "reauthorization_required"
        | "disabled"
        | "error"
      smkon_revenue_domain: "paid_media" | "owned_sales" | "affiliate"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      smkon_commission_status: [
        "pending",
        "approved",
        "settled",
        "cancelled",
        "reversed",
        "paid",
      ],
      smkon_connection_status: [
        "pending",
        "connected",
        "reauthorization_required",
        "disabled",
        "error",
      ],
      smkon_revenue_domain: ["paid_media", "owned_sales", "affiliate"],
    },
  },
} as const

