from __future__ import annotations

from datetime import datetime
from typing import Any

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    MetaData,
    SmallInteger,
    Text,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

SCHEMA = "krikbuzz"


class Base(DeclarativeBase):
    metadata = MetaData(schema=SCHEMA)


class User(Base):
    __tablename__ = "users"
    id: Mapped[str] = mapped_column(UUID(as_uuid=False), primary_key=True, server_default=text("gen_random_uuid()"))
    email: Mapped[str] = mapped_column(Text, unique=True, nullable=False)
    name: Mapped[str] = mapped_column(Text, nullable=False)
    password_hash: Mapped[str] = mapped_column(Text, nullable=False)
    role: Mapped[str] = mapped_column(Text, nullable=False, server_default="fan")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class Match(Base):
    __tablename__ = "matches"
    id: Mapped[str] = mapped_column(Text, primary_key=True)
    status: Mapped[str] = mapped_column(Text, nullable=False, server_default="live")
    current_cycle: Mapped[int] = mapped_column(BigInteger, nullable=False, server_default="1")
    current_innings: Mapped[int] = mapped_column(SmallInteger, nullable=False, server_default="1")
    last_seq: Mapped[int] = mapped_column(BigInteger, nullable=False, server_default="0")
    snapshot: Mapped[dict[str, Any]] = mapped_column(JSONB, nullable=False, server_default=text("'{}'::jsonb"))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class Cycle(Base):
    __tablename__ = "cycles"
    match_id: Mapped[str] = mapped_column(Text, ForeignKey("krikbuzz.matches.id"), primary_key=True)
    cycle_id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    team_first: Mapped[str] = mapped_column(Text, nullable=False)
    team_second: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(Text, nullable=False, server_default="live")
    result: Mapped[str | None] = mapped_column(Text)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    ended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class Player(Base):
    __tablename__ = "players"
    id: Mapped[str] = mapped_column(Text, primary_key=True)
    team_id: Mapped[str] = mapped_column(Text, nullable=False)
    name: Mapped[str] = mapped_column(Text, nullable=False)
    batting_order: Mapped[int] = mapped_column(SmallInteger, nullable=False)


class Innings(Base):
    __tablename__ = "innings"
    match_id: Mapped[str] = mapped_column(Text, primary_key=True)
    cycle_id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    innings: Mapped[int] = mapped_column(SmallInteger, primary_key=True)
    batting_team: Mapped[str] = mapped_column(Text, nullable=False)
    bowling_team: Mapped[str] = mapped_column(Text, nullable=False)
    runs: Mapped[int] = mapped_column(Integer, nullable=False, server_default="0")
    wickets: Mapped[int] = mapped_column(SmallInteger, nullable=False, server_default="0")
    legal_balls: Mapped[int] = mapped_column(SmallInteger, nullable=False, server_default="0")
    deliveries: Mapped[int] = mapped_column(Integer, nullable=False, server_default="0")
    extras: Mapped[int] = mapped_column(Integer, nullable=False, server_default="0")
    striker_id: Mapped[str] = mapped_column(Text, ForeignKey("krikbuzz.players.id"), nullable=False)
    non_striker_id: Mapped[str] = mapped_column(Text, ForeignKey("krikbuzz.players.id"), nullable=False)
    next_batter_order: Mapped[int] = mapped_column(SmallInteger, nullable=False, server_default="3")
    free_hit: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="false")
    target: Mapped[int | None] = mapped_column(Integer)
    status: Mapped[str] = mapped_column(Text, nullable=False, server_default="live")
    __table_args__ = (
        ForeignKeyConstraint(["match_id", "cycle_id"], ["krikbuzz.cycles.match_id", "krikbuzz.cycles.cycle_id"]),
        {"schema": SCHEMA},
    )


class Over(Base):
    __tablename__ = "overs"
    match_id: Mapped[str] = mapped_column(Text, primary_key=True)
    cycle_id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    innings: Mapped[int] = mapped_column(SmallInteger, primary_key=True)
    over_no: Mapped[int] = mapped_column(SmallInteger, primary_key=True)
    state: Mapped[str] = mapped_column(Text, nullable=False, server_default="open")
    runs: Mapped[int] = mapped_column(Integer, nullable=False, server_default="0")
    legal_balls: Mapped[int] = mapped_column(SmallInteger, nullable=False, server_default="0")
    deliveries: Mapped[int] = mapped_column(Integer, nullable=False, server_default="0")
    bowler_id: Mapped[str | None] = mapped_column(Text, ForeignKey("krikbuzz.players.id"))
    started_seq: Mapped[int | None] = mapped_column(BigInteger)
    ended_seq: Mapped[int | None] = mapped_column(BigInteger)
    __table_args__ = (
        ForeignKeyConstraint(
            ["match_id", "cycle_id", "innings"], ["krikbuzz.innings.match_id", "krikbuzz.innings.cycle_id", "krikbuzz.innings.innings"]
        ),
        {"schema": SCHEMA},
    )


class Ball(Base):
    __tablename__ = "balls"
    match_id: Mapped[str] = mapped_column(Text, primary_key=True)
    seq: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    cycle_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    innings: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    over_no: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    ball_in_over: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    delivery_in_over: Mapped[int] = mapped_column(Integer, nullable=False)
    kind: Mapped[str] = mapped_column(Text, nullable=False)
    legal: Mapped[bool] = mapped_column(Boolean, nullable=False)
    bat_runs: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    extras: Mapped[int] = mapped_column(SmallInteger, nullable=False, server_default="0")
    wicket: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="false")
    wicket_type: Mapped[str | None] = mapped_column(Text)
    batter_id: Mapped[str] = mapped_column(Text, ForeignKey("krikbuzz.players.id"), nullable=False)
    bowler_id: Mapped[str] = mapped_column(Text, ForeignKey("krikbuzz.players.id"), nullable=False)
    dismissed_batter_id: Mapped[str | None] = mapped_column(Text, ForeignKey("krikbuzz.players.id"))
    event_snapshot: Mapped[dict[str, Any]] = mapped_column(JSONB, nullable=False)
    commentary: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    commentary_status: Mapped[str] = mapped_column(Text, nullable=False, server_default="pending")
    commentary_attempts: Mapped[int] = mapped_column(SmallInteger, nullable=False, server_default="0")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=text("clock_timestamp()"))
    __table_args__ = (
        ForeignKeyConstraint(
            ["match_id", "cycle_id", "innings", "over_no"],
            ["krikbuzz.overs.match_id", "krikbuzz.overs.cycle_id", "krikbuzz.overs.innings", "krikbuzz.overs.over_no"],
        ),
        {"schema": SCHEMA},
    )


class Prediction(Base):
    __tablename__ = "predictions"
    id: Mapped[str] = mapped_column(UUID(as_uuid=False), primary_key=True, server_default=text("gen_random_uuid()"))
    user_id: Mapped[str] = mapped_column(UUID(as_uuid=False), ForeignKey("krikbuzz.users.id"), nullable=False)
    match_id: Mapped[str] = mapped_column(Text, nullable=False)
    cycle_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    innings: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    over_no: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    bucket: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(Text, nullable=False, server_default="pending")
    points: Mapped[int | None] = mapped_column(SmallInteger)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    settled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    __table_args__ = (
        ForeignKeyConstraint(
            ["match_id", "cycle_id", "innings", "over_no"],
            ["krikbuzz.overs.match_id", "krikbuzz.overs.cycle_id", "krikbuzz.overs.innings", "krikbuzz.overs.over_no"],
        ),
        {"schema": SCHEMA},
    )


class ChatMessage(Base):
    __tablename__ = "chat_messages"
    id: Mapped[str] = mapped_column(UUID(as_uuid=False), primary_key=True, server_default=text("gen_random_uuid()"))
    match_id: Mapped[str] = mapped_column(Text, ForeignKey("krikbuzz.matches.id"), nullable=False)
    user_id: Mapped[str] = mapped_column(UUID(as_uuid=False), ForeignKey("krikbuzz.users.id"), nullable=False)
    text: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=text("clock_timestamp()"))


class ChatAttempt(Base):
    __tablename__ = "chat_attempts"
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    user_id: Mapped[str] = mapped_column(UUID(as_uuid=False), ForeignKey("krikbuzz.users.id"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=text("clock_timestamp()"))


class AskAttempt(Base):
    __tablename__ = "ask_attempts"
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    user_id: Mapped[str] = mapped_column(UUID(as_uuid=False), ForeignKey("krikbuzz.users.id"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=text("clock_timestamp()"))


class InningsSummary(Base):
    __tablename__ = "innings_summaries"
    match_id: Mapped[str] = mapped_column(Text, primary_key=True)
    cycle_id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    innings: Mapped[int] = mapped_column(SmallInteger, primary_key=True)
    summary: Mapped[dict[str, Any]] = mapped_column(JSONB, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
