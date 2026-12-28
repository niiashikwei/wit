from typing import Optional

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Article, Comment, User
from app.ports import Repository, UnitOfWork


class SqlUserRepository(Repository[User]):
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get(self, id: int) -> Optional[User]:
        return await self.session.get(User, id)

    async def list(self, offset: int = 0, limit: int = 50) -> list[User]:
        rows = await self.session.execute(select(User).offset(offset).limit(limit))
        return list(rows.scalars())

    async def add(self, item: User) -> User:
        self.session.add(item)
        await self.session.flush()
        return item

    async def update(self, item: User) -> User:
        return await self.session.merge(item)

    async def delete(self, id: int) -> None:
        await self.session.execute(delete(User).where(User.id == id))


class SqlArticleRepository(Repository[Article]):
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get(self, id: int) -> Optional[Article]:
        return await self.session.get(Article, id)

    async def list(self, offset: int = 0, limit: int = 50) -> list[Article]:
        rows = await self.session.execute(select(Article).order_by(Article.created.desc()).offset(offset).limit(limit))
        return list(rows.scalars())

    async def add(self, item: Article) -> Article:
        self.session.add(item)
        return item

    async def update(self, item: Article) -> Article:
        raise NotImplementedError("articles are immutable; add a revision")

    async def delete(self, id: int) -> None:
        raise NotImplementedError("articles are archived, never deleted")


class CommentRepository(Repository[Comment]):
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get(self, id: int) -> Optional[Comment]:
        return await self.session.get(Comment, id)

    async def list(self, offset: int = 0, limit: int = 50) -> list[Comment]:
        """Comments are only listed per article."""
        raise NotImplementedError

    async def add(self, item: Comment) -> Comment:
        self.session.add(item)
        return item

    async def update(self, item: Comment) -> Comment:
        return await self.session.merge(item)

    async def delete(self, id: int) -> None:
        await self.session.execute(delete(Comment).where(Comment.id == id))


class SqlUnitOfWork(UnitOfWork):
    def __init__(self, session_factory) -> None:
        self._factory = session_factory

    async def __aenter__(self) -> "SqlUnitOfWork":
        self.session = self._factory()
        self.users = SqlUserRepository(self.session)
        return self

    async def __aexit__(self, *exc) -> None:
        await self.rollback()
        await self.session.close()

    async def commit(self) -> None:
        await self.session.commit()

    async def rollback(self) -> None:
        await self.session.rollback()


class AutocommitUnitOfWork(UnitOfWork):
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def __aenter__(self) -> "AutocommitUnitOfWork":
        return self

    async def __aexit__(self, *exc) -> None:
        await self.session.commit()

    async def commit(self) -> None:
        pass

    async def rollback(self) -> None:
        raise NotImplementedError("autocommit sessions cannot roll back")
